/*
 * Runs in the page you clicked on, once, and hands back what it says about the job. Most job
 * sites describe their posting for search engines (a schema.org JobPosting); that is used when
 * it's there, else the page's main heading. Text you highlighted is taken as the description.
 */
;(() => {
  const MAX_DESCRIPTION = 30_000 // what JobBear keeps (backend: MAX_POSTING_LENGTH)
  const BLOCKS = new Set(
    'ADDRESS ARTICLE BLOCKQUOTE BR DIV DL DT DD FOOTER H1 H2 H3 H4 H5 H6 HEADER HR LI OL P SECTION TABLE TR UL'.split(
      ' ',
    ),
  )

  const clean = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '')
  const list = (value) => (Array.isArray(value) ? value : value ? [value] : [])
  // DOMParser makes a separate, inert document: nothing in the text runs or loads.
  const parse = (html) => new DOMParser().parseFromString(html, 'text/html').body

  /** Text with its line breaks, and "- " before list items. */
  function textOf(node) {
    let text = ''
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) text += child.data.replace(/\s+/g, ' ')
      else if (child.nodeType === Node.ELEMENT_NODE && !/^(SCRIPT|STYLE)$/.test(child.tagName)) {
        const inner = textOf(child)
        if (child.tagName === 'LI') text += `\n- ${inner.trim()}\n`
        else if (/^(P|H[1-6])$/.test(child.tagName)) text += `\n\n${inner}\n\n`
        else text += BLOCKS.has(child.tagName) ? `\n${inner}\n` : inner
      }
    }
    return text
  }

  function description(value) {
    if (typeof value !== 'string') return ''
    let html = value
    // Some sites escape the HTML once more: "&lt;p&gt;".
    if (!/<[a-z]/i.test(html) && /&lt;[a-z/]/i.test(html)) html = parse(html).textContent
    const text = /<[a-z]/i.test(html) ? textOf(parse(html)) : parse(html).textContent
    return tidy(text)
  }

  const tidy = (text) =>
    text
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/^(- .*)\n\n(?=- )/gm, '$1\n')
      .trim()
      .slice(0, MAX_DESCRIPTION)

  /** Every JobPosting in the page's data for search engines, however it is nested. */
  function postings() {
    const found = []
    const look = (value) => {
      if (Array.isArray(value)) value.forEach(look)
      else if (value && typeof value === 'object') {
        if (list(value['@type']).includes('JobPosting')) found.push(value)
        else look(value['@graph'])
      }
    }
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        look(JSON.parse(script.textContent))
      } catch {
        // Broken data on their side; the heading is used instead.
      }
    }
    return found
  }

  function place(posting) {
    const places = list(posting.jobLocation).map(({ address } = {}) => {
      if (typeof address === 'string') return clean(address)
      const country = address?.addressCountry
      return [address?.addressLocality, address?.addressRegion, country?.name ?? country]
        .map(clean)
        .filter((part, i, parts) => part && parts.indexOf(part) === i)
        .join(', ')
    })
    return [...new Set(places.filter(Boolean))].join('; ')
  }

  const heading = clean(document.querySelector('h1')?.textContent)
  const all = postings()
  // A page that lists several jobs: only the one its heading names, never a guess.
  const posting = all.length === 1 ? all[0] : all.find((one) => clean(one.title) === heading)
  const organization = posting?.hiringOrganization

  const highlighted = tidy(String(window.getSelection() ?? ''))
  const job = {
    position: clean(posting?.title) || heading,
    company:
      clean(organization?.name ?? organization) ||
      clean(document.querySelector('meta[property="og:site_name"]')?.content),
    location: posting ? place(posting) : '',
    remote: list(posting?.jobLocationType).includes('TELECOMMUTE'),
    description: highlighted || description(posting?.description),
    highlighted: Boolean(highlighted),
    // The page says so itself, so the job can be saved without asking. A heading is a guess.
    sure: Boolean(clean(posting?.title) && clean(organization?.name ?? organization)),
  }
  // The value of the last expression is what the extension receives.
  return Object.fromEntries(Object.entries(job).filter(([, value]) => value))
})()
