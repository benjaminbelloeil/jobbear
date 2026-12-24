import { renderPage } from '../entry-server'
import { headTags, sitemap } from './head'
import { APP_PATHS, PUBLIC_PAGES, publicPage } from './pages'
// The route table as text: reading it is the only way to see every <Route path>.
import appSource from '../App.tsx?raw'

const at = (path: string) => {
  const page = publicPage(path)
  if (!page) throw new Error(`${path} is not a public page`)
  return page
}

describe('Addresses', () => {
  it('knows every route in App.tsx, so none answers with a 404', () => {
    const devOnly = ['/styleguide', '/__error']
    const routes = [...appSource.matchAll(/path="(\/[^"]*)"/g)]
      .map((match) => match[1] ?? '')
      .filter((path) => !devOnly.includes(path))
    expect(routes.length).toBeGreaterThan(10)

    const matches = (path: string) =>
      publicPage(path) !== undefined ||
      APP_PATHS.some((p) => (p.endsWith('/*') ? path.startsWith(p.slice(0, -1)) : p === path))
    expect(routes.filter((path) => !matches(path))).toEqual([])
  })
})

describe('Public pages', () => {
  it.each(PUBLIC_PAGES.filter((page) => page.prerender).map((page) => page.path))(
    '%s has its real text without JavaScript',
    (path) => {
      const html = renderPage(path)
      expect(html).toContain('<h1')
      expect(html.replace(/<[^>]+>/g, '').length).toBeGreaterThan(3000)
      expect(html).not.toContain('reveal-armed') // that class hides what hasn't scrolled in yet
    },
  )

  it('has its own title and a description short enough for search results', () => {
    const titles = PUBLIC_PAGES.map((page) => page.title)
    expect(new Set(titles).size).toBe(titles.length)
    for (const { description } of PUBLIC_PAGES) {
      expect(description.length).toBeGreaterThan(70)
      expect(description.length).toBeLessThanOrEqual(160)
    }
  })
})

describe('Head tags', () => {
  it('points each language at the other', () => {
    const head = headTags(at('/privacidad'))
    expect(head).toContain('rel="canonical" href="https://jobbear.org/privacidad"')
    expect(head).toContain('hreflang="es" href="https://jobbear.org/privacidad"')
    expect(head).toContain('hreflang="en" href="https://jobbear.org/privacy"')
  })

  it('escapes text, so a quote can’t break out of a tag', () => {
    const head = headTags({ ...at('/login'), title: 'A "b" <c>' })
    expect(head).toContain('content="A &quot;b&quot; &lt;c>"')
  })

  it('describes the app with the prices shown on the page', () => {
    const json = /<script[^>]*>(.*)<\/script>/.exec(headTags(at('/')))?.[1] ?? ''
    const data = JSON.parse(json) as { '@graph': { offers?: { name: string; price: string }[] }[] }
    expect(data['@graph'][1]?.offers?.map((o) => `${o.name} ${o.price}`)).toEqual([
      'Free account 0',
      'Hunt Pass 12',
      'Season Pass 29',
    ])
  })
})

it('lists every public page in the sitemap', () => {
  for (const { path } of PUBLIC_PAGES) {
    expect(sitemap()).toContain(`<loc>https://jobbear.org${path}</loc>`)
  }
})
