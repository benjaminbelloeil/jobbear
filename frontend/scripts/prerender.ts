/*
 * The last step of `npm run build`. Vite writes one dist/index.html, which is only a loading
 * screen until JavaScript runs. This turns it into:
 *
 *   index.html, privacy.html, …  one file per public page, with its real text, title and
 *                                description (src/seo/pages.ts)
 *   app.html                     the empty page behind every signed-in address
 *   404.html                     sent with a real 404 status (wrangler.toml)
 *   _redirects                   which addresses get app.html
 *   sitemap.xml, robots.txt      for search engines
 *   jobbear-extension.zip        the browser extension, to download from /extension
 */
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import { zipFolder } from './zip.ts'

const dist = new URL('../dist/', import.meta.url)
const {
  APP_PATHS,
  PUBLIC_PAGES,
  SITE_URL,
  headTags,
  hiddenHead,
  renderPage,
  sitemap,
}: typeof import('../src/entry-server') = await import(
  // Built just before this by `vite build --ssr`; a variable path keeps tsc from looking for it.
  new URL('../node_modules/.prerender/entry-server.js', import.meta.url).href
)

const HEAD = '<title>JobBear</title>'
const BODY = '<!--page-->'
const LANG = '<html lang="en">'

const template = await readFile(new URL('index.html', dist), 'utf8')
for (const marker of [HEAD, BODY, LANG]) {
  if (template.split(marker).length !== 2) {
    throw new Error(`index.html must contain ${marker} exactly once`)
  }
}

/** The replacements are functions because a "$" in plain replacement text has a meaning. */
const html = (head: string, body = '', lang = 'en') =>
  template
    .replace(LANG, () => `<html lang="${lang}">`)
    .replace(HEAD, () => head)
    .replace(BODY, () => body)

const write = (name: string, text: string) => writeFile(new URL(name, dist), text)

for (const page of PUBLIC_PAGES) {
  const body = page.prerender ? renderPage(page.path) : ''
  if (page.prerender && !body.includes('<h1')) {
    throw new Error(`${page.path} was written without its heading`)
  }
  const name = page.path === '/' ? 'index.html' : `${page.path.slice(1)}.html`
  await write(name, html(headTags(page), body, page.lang))
}

await write('app.html', html(hiddenHead('JobBear')))
await write('404.html', html(hiddenHead('Page not found · JobBear')))
await write('_redirects', APP_PATHS.map((path) => `${path} /app 200\n`).join(''))
await write('sitemap.xml', sitemap())
await write('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`)

// The browser extension, for /extension to offer as a download.
const extension = fileURLToPath(new URL('../../extension/', import.meta.url))
await writeFile(new URL('jobbear-extension.zip', dist), zipFolder(extension, 'jobbear-extension'))

console.log(`Wrote ${PUBLIC_PAGES.length} public pages, app.html and 404.html.`)
