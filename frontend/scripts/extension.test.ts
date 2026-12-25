/** Tests the browser extension's own files (extension/), exactly as they ship. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

const folder = join(import.meta.dirname, '../../extension')
const readPage = readFileSync(join(folder, 'read-page.js'), 'utf8')

type Job = Record<string, unknown>
const { formAddress, fromAddress, isOffLimits } = (await import(
  /* @vite-ignore */ `data:text/javascript,${encodeURIComponent(readFileSync(join(folder, 'job.js'), 'utf8'))}`
)) as {
  formAddress: (jobbear: string, job: Job) => string
  fromAddress: (address: string, title: string) => Job
  isOffLimits: (url: string) => boolean
}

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

  it('uses the heading when the page says nothing else', () => {
    document.head.innerHTML = '<meta property="og:site_name" content="Acme" />'
    expect(read('<h1> Data \n Engineer </h1>')).toEqual({
      position: 'Data Engineer',
      company: 'Acme',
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

  it('puts the job after the #, whatever it contains', () => {
    const job = { position: 'R&D #1 – 100%', url: 'https://a.co/?b=1#c' }
    const url = new URL(formAddress('https://jobbear.org', job))
    expect(url.search).toBe('')
    expect(JSON.parse(decodeURIComponent(url.hash.slice('#job='.length)))).toEqual(job)
  })
})
