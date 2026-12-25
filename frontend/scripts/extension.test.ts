/** Tests the browser extension's own files (extension/), exactly as they ship. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { inflateRawSync } from 'node:zlib'

import { afterEach, describe, expect, it } from 'vitest'

import { zipFolder } from './zip.ts'

const folder = join(import.meta.dirname, '../../extension')
const readPage = readFileSync(join(folder, 'read-page.js'), 'utf8')

type Job = Record<string, unknown>
const load = (file: string): Promise<unknown> =>
  import(
    /* @vite-ignore */ `data:text/javascript,${encodeURIComponent(readFileSync(join(folder, file), 'utf8'))}`
  )
const { formAddress, fromAddress, isOffLimits, similarRole } = (await load('job.js')) as {
  formAddress: (jobbear: string, job: Job) => string
  fromAddress: (address: string, title: string) => Job
  isOffLimits: (url: string) => boolean
  similarRole: (a: string, b: string) => boolean
}
const { fromHighlight } = (await load('highlight.js')) as { fromHighlight: (text: string) => Job }

/** What the script hands back when it runs in a page with this content. */
function read(body: string, ...data: unknown[]): Job {
  const scripts = data.map(
    (item) =>
      `<script type="application/ld+json">${typeof item === 'string' ? item : JSON.stringify(item).replaceAll('<', '\\u003c')}</script>`,
  )
  document.body.innerHTML = body + scripts.join('')
  // An indirect eval gives the value of the last expression, like chrome.scripting does.
  return (0, eval)(readPage) as Job
}

const POSTING = {
  '@context': 'https://schema.org',
  '@type': 'JobPosting',
  title: 'Backend Engineer',
  hiringOrganization: { '@type': 'Organization', name: 'Acme' },
  jobLocation: {
    address: { addressLocality: 'Zürich', addressRegion: 'Zürich', addressCountry: 'CH' },
  },
  description:
    '<p>We build <b>APIs</b>.</p><h3>You have</h3><ul><li><p>Python</p></li> <li>SQL</li></ul>',
}

describe('reading a page', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    document.head.innerHTML = ''
  })

  it('reads the job a page describes for search engines', () => {
    expect(read('<h1>Careers</h1>', POSTING)).toEqual({
      position: 'Backend Engineer',
      company: 'Acme',
      location: 'Zürich, CH',
      description: 'We build APIs.\n\nYou have\n\n- Python\n- SQL',
      sure: true,
    })
  })

  it('reads one nested among other data, with escaped HTML and broken data beside it', () => {
    const job = read('', '{broken', {
      '@graph': [
        { '@type': 'WebSite' },
        {
          ...POSTING,
          jobLocationType: 'TELECOMMUTE',
          description: '&lt;p&gt;R&amp;amp;D&lt;/p&gt;',
        },
      ],
    })
    expect(job).toMatchObject({ company: 'Acme', remote: true, description: 'R&D' })
  })

  it('never guesses between several jobs', () => {
    const other = { ...POSTING, title: 'Designer' }
    expect(read('<h1>Open roles</h1>', [POSTING, other])).toEqual({ position: 'Open roles' })
    expect(read('<h1>Designer</h1>', [POSTING, other])).toMatchObject({
      company: 'Acme',
      position: 'Designer',
    })
  })

  it('is not sure of a heading, so the panel asks before saving it', () => {
    // toEqual: no `sure`.
    document.head.innerHTML = '<meta property="og:site_name" content="Acme" />'
    expect(read('<h1> Data \n Engineer </h1>')).toEqual({
      position: 'Data Engineer',
      company: 'Acme',
    })
  })

  it('prefers the text you highlighted', () => {
    document.body.innerHTML = '<h1>Dev</h1><p id="mine">Only this part.</p>'
    window.getSelection()!.selectAllChildren(document.querySelector('#mine')!)
    expect((0, eval)(readPage)).toEqual({
      position: 'Dev',
      description: 'Only this part.',
      highlighted: true,
    })
  })

  it('does not run anything inside a description', () => {
    read('', {
      ...POSTING,
      description: '<img src=x onerror="window.hacked=1"><script>window.hacked=1</script>Hi',
    })
    expect('hacked' in window).toBe(false)
  })
})

describe('reading the address and title', () => {
  it('takes the role and company from a LinkedIn tab, signed in or out', () => {
    expect(
      fromAddress(
        'https://www.linkedin.com/jobs/view/42/?trk=x',
        '(3) Data | ML Engineer | Acme | LinkedIn',
      ),
    ).toEqual({
      url: 'https://www.linkedin.com/jobs/view/42/',
      position: 'Data | ML Engineer',
      company: 'Acme',
    })
    expect(
      fromAddress(
        'https://mx.linkedin.com/jobs/view/dev-at-acme-42',
        'Acme hiring Dev in Zürich, Switzerland | LinkedIn',
      ),
    ).toEqual({
      url: 'https://www.linkedin.com/jobs/view/42/',
      company: 'Acme',
      position: 'Dev',
      location: 'Zürich, Switzerland',
    })
  })

  it('keeps only the link from a search page', () => {
    expect(
      fromAddress(
        'https://www.linkedin.com/jobs/search/?currentJobId=42&keywords=dev',
        'Dev Jobs | Zürich | LinkedIn',
      ),
    ).toEqual({ url: 'https://www.linkedin.com/jobs/view/42/' })
    expect(fromAddress('https://ch.indeed.com/jobs?q=dev&vjk=a1', 'dev jobs')).toEqual({
      url: 'https://ch.indeed.com/viewjob?jk=a1',
    })
  })

  it('leaves the rest of a link alone and ignores browser pages', () => {
    expect(fromAddress('https://stripe.com/jobs?gh_jid=1&utm_source=x', '')).toEqual({
      url: 'https://stripe.com/jobs?gh_jid=1',
    })
    expect(fromAddress('chrome://extensions', 'Extensions')).toEqual({})
  })

  it('knows which sites it must not read', () => {
    for (const url of [
      'https://www.linkedin.com/jobs',
      'https://ch.indeed.com/x',
      'https://indeed.co.uk/x',
    ])
      expect(isOffLimits(url)).toBe(true)
    for (const url of [
      'https://acme.com/linkedin.com',
      'https://notlinkedin.com/',
      'https://indeed.acme.com/',
    ])
      expect(isOffLimits(url)).toBe(false)
  })

  it('tells the same role in other words from another role', () => {
    expect(similarRole('Backend Engineer (m/f/d)', 'Senior Backend Engineer')).toBe(true)
    expect(similarRole('Ingeniero de Datos', 'INGENIERO DE DATOS - México')).toBe(true)
    expect(similarRole('', 'Backend Engineer')).toBe(true)
    expect(similarRole('Backend Engineer', 'Careers at Acme')).toBe(false)
    expect(similarRole('Backend Engineer', 'Sales Engineer')).toBe(false)
  })

  it('puts the job after the #, whatever it contains', () => {
    const job = { position: 'R&D #1 – 100%', url: 'https://a.co/?b=1#c' }
    const url = new URL(formAddress('https://jobbear.org', job))
    expect(url.search).toBe('')
    expect(JSON.parse(decodeURIComponent(url.hash.slice('#job='.length)))).toEqual(job)
  })
})

describe('reading a highlight', () => {
  const DESCRIPTION = 'We build APIs in Python and SQL.\n\nYou have three years of experience.'

  it('takes the description alone', () => {
    expect(fromHighlight(DESCRIPTION)).toEqual({ description: DESCRIPTION })
  })

  it('takes the role, company and place above it, and stops where LinkedIn goes on', () => {
    const page = `Acme logo\nAcme\nShare\nShow more options\nData Engineer (Verified)\nZürich, Switzerland · 2 weeks ago · Over 100 applicants\nEasy Apply\nSave\nAbout the job\n${DESCRIPTION}\n… more\nSimilar jobs`
    expect(fromHighlight(page)).toEqual({
      company: 'Acme',
      position: 'Data Engineer (Verified)',
      location: 'Zürich, Switzerland',
      description: DESCRIPTION,
    })
  })

  it('works in Spanish, and with only the top highlighted', () => {
    expect(
      fromHighlight('Acme\nIngeniero de datos\nMéxico · hace 2 días · 30 solicitudes'),
    ).toEqual({ company: 'Acme', position: 'Ingeniero de datos', location: 'México' })
  })

  it('ignores a stray word', () => {
    expect(fromHighlight('')).toEqual({})
    expect(fromHighlight('Python')).toEqual({})
  })
})

describe('the download', () => {
  it('holds every file the manifest names, unchanged', () => {
    const zip = zipFolder(`${folder}/`, 'jobbear-extension')
    const files = new Map<string, Buffer>()
    // Each file: a 30-byte header with the sizes, its name, then its data.
    for (let at = 0; zip.toString('latin1', at, at + 4) === 'PK\x03\x04';) {
      const packed = zip.readUInt32LE(at + 18)
      const start = at + 30 + zip.readUInt16LE(at + 26)
      const data = inflateRawSync(zip.subarray(start, start + packed))
      files.set(zip.toString('utf8', at + 30, start), data)
      at = start + packed
    }
    const manifest = files.get('jobbear-extension/manifest.json')!
    expect(manifest.equals(readFileSync(join(folder, 'manifest.json')))).toBe(true)
    for (const [, name] of manifest.toString().matchAll(/"([\w/-]+\.(?:js|html|png))"/g))
      expect(files.has(`jobbear-extension/${name}`), name).toBe(true)
  })
})
