import { REPO_URL } from '../components/landing/siteLinks'
import { PASS_PRICES, PASSES } from '../lib/passes'
import { PUBLIC_PAGES, SITE_URL, type PublicPage } from './pages'

const IMAGE = `${SITE_URL}/social-preview.png`

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')

const offer = (name: string, price: string) => ({
  '@type': 'Offer',
  name,
  price: price.replace('$', ''),
  priceCurrency: 'USD',
})

/** The facts about JobBear in the format search engines read (schema.org). */
function structuredData(description: string) {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', name: 'JobBear', url: `${SITE_URL}/` },
      {
        '@type': 'SoftwareApplication',
        name: 'JobBear',
        url: `${SITE_URL}/`,
        description,
        image: IMAGE,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        license: `${REPO_URL}/blob/main/LICENSE`,
        sameAs: REPO_URL,
        offers: [
          offer('Free account', '$0'),
          ...PASSES.map((pass) => offer(pass.name, PASS_PRICES.usd[pass.kind].listed)),
        ],
      },
    ],
  }
}

/** Everything in <head> that differs per public page, ready to put into the HTML. */
export function headTags(page: PublicPage): string {
  const url = SITE_URL + page.path
  const title = escape(page.title)
  const description = escape(page.description)
  const tags = [
    `<title>${title}</title>`,
    `<meta name="description" content="${description}" />`,
    `<link rel="canonical" href="${url}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="JobBear" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${IMAGE}" />`,
    `<meta property="og:image:width" content="1280" />`,
    `<meta property="og:image:height" content="640" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ]
  if (page.translation) {
    const other = page.lang === 'en' ? 'es' : 'en'
    tags.push(
      `<link rel="alternate" hreflang="${page.lang}" href="${url}" />`,
      `<link rel="alternate" hreflang="${other}" href="${SITE_URL}${page.translation}" />`,
      // Anyone searching in a third language gets the English page.
      `<link rel="alternate" hreflang="x-default" href="${page.lang === 'en' ? url : SITE_URL + page.translation}" />`,
    )
  }
  if (page.path === '/') {
    // "<" is escaped so no text can close the script tag early.
    const json = JSON.stringify(structuredData(page.description)).replace(/</g, '\\u003c')
    tags.push(`<script type="application/ld+json">${json}</script>`)
  }
  return tags.join('\n    ')
}

/** For pages that shouldn't be in search results: the signed-in app and "not found". */
export const hiddenHead = (title: string) =>
  `<title>${escape(title)}</title>\n    <meta name="robots" content="noindex" />`

export function sitemap(): string {
  const urls = PUBLIC_PAGES.map((page) => `  <url><loc>${SITE_URL}${page.path}</loc></url>`)
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n')
}
