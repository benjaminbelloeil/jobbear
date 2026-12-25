/**
 * A saved job description is plain text. This finds its headings, lists and paragraphs, so it
 * can be read like the original page. The saved text itself never changes.
 */
export type PostingBlock =
  { kind: 'heading' | 'paragraph'; text: string } | { kind: 'list'; items: string[] }

interface Line {
  text: string
  bullet: boolean
  /** An empty line (or the start or end of the text) comes before / after it. */
  gapBefore: boolean
  gapAfter: boolean
}

const BULLET = /^(?:[•●▪■◦○‣∙·]\s*|[-–—*]\s+)/
const LONE_BULLET = /^[•●▪■◦○‣∙·*–—-]$/

/** Headings most postings use, for text that has no blank lines to show where one is. */
const KNOWN_HEADING = new RegExp(
  `^(${[
    '(about|sobre|acerca de) (?!\\d).{1,40}',
    'who (we|you) are',
    'what (you|we).{1,40}',
    '(your |key |main |core |minimum |basic |preferred |desired |required |job )*(responsibilities|requirements|qualifications|skills|benefits|perks)( (and|&) [a-z]+)?',
    'nice[- ]to[- ]haves?',
    'bonus points',
    'the (role|team|job|position)',
    '(job |role )?(description|overview|summary)',
    'our ((tech )?stack|team|mission|benefits)',
    'responsabilidades|requisitos|funciones|beneficios|(qué )?ofrecemos',
    'qué (buscamos|harás)',
  ].join('|')}):?$`,
  'i',
)
/** Headings that a list follows, even when the text lost its bullets. */
const BEFORE_LIST =
  /responsib|requirement|qualif|skill|benefit|perk|nice[- ]to|bonus|good fit|you('|’)ll|you will|you (have|bring|need)|looking for|we offer|stack|requisito|funciones|ofrecemos|buscamos|harás/i

function readLines(text: string): Line[] {
  const lines: Line[] = []
  let gap = true
  let lone = false
  for (const raw of text.split(/\r?\n/)) {
    const trimmed = raw.replace(/\s+/g, ' ').trim()
    if (!trimmed) {
      gap = true
      continue
    }
    // Some pages copy the bullet on a line of its own, above its text.
    if (LONE_BULLET.test(trimmed)) {
      lone = true
      continue
    }
    const content = trimmed.replace(BULLET, '')
    const last = lines.at(-1)
    if (last) last.gapAfter = gap
    lines.push({
      text: content,
      bullet: lone || content !== trimmed,
      gapBefore: gap,
      gapAfter: true,
    })
    gap = false
    lone = false
  }
  return lines
}

const looksLikeHeading = ({ text, bullet }: Line) =>
  !bullet &&
  text.length <= 80 &&
  text.split(' ').length <= 11 &&
  /^[¿¡"“]?[\p{Lu}\p{N}]/u.test(text) &&
  !/[.,;!]$/.test(text) &&
  !/:\s|@|:\/\//.test(text)

const isSureHeading = (line: Line) =>
  looksLikeHeading(line) &&
  (line.text.endsWith(':') ||
    KNOWN_HEADING.test(line.text) ||
    (/\p{Lu}{4}/u.test(line.text) && line.text === line.text.toUpperCase()))

function findHeadings(lines: Line[], hasBullets: boolean): boolean[] {
  const sure = lines.map(isSureHeading)
  // A short line standing alone is probably a heading. Three in a row are a list of facts.
  const maybe = lines.map(
    (line, i) =>
      sure[i] ||
      (looksLikeHeading(line) && line.gapBefore && (line.gapAfter || !!lines[i + 1]?.bullet)),
  )
  let title = ''
  return lines.map(({ text }, i) => {
    if (i === lines.length - 1) return false // nothing under it
    let heading = !!sure[i]
    if (!heading && maybe[i]) {
      let from = i
      let to = i
      while (maybe[from - 1]) from--
      while (maybe[to + 1]) to++
      heading = to - from < 2
      // In a list that lost its bullets, a short item looks the same as a heading.
      if (!hasBullets && BEFORE_LIST.test(title)) {
        heading &&= text.split(' ').length <= 3 && !text.includes(',')
      }
    }
    if (heading) title = text
    return heading
  })
}

export function postingBlocks(text: string): PostingBlock[] {
  const lines = readLines(text)
  const hasBullets = lines.some((line) => line.bullet)
  const headings = findHeadings(lines, hasBullets)
  const blocks: PostingBlock[] = []

  const add = (line: Line, asItem: boolean) => {
    const last = blocks.at(-1)
    // A sentence cut across two lines goes on in lower case.
    if (last && last.kind !== 'heading' && !line.bullet && !line.gapBefore) {
      if (/^\p{Ll}/u.test(line.text)) {
        if (last.kind === 'list') last.items.push(`${last.items.pop()} ${line.text}`)
        else last.text += ` ${line.text}`
        return
      }
    }
    if (!asItem) blocks.push({ kind: 'paragraph', text: line.text })
    else if (last?.kind === 'list') last.items.push(line.text)
    else blocks.push({ kind: 'list', items: [line.text] })
  }

  for (let i = 0; i < lines.length;) {
    let title = ''
    if (headings[i]) {
      title = lines[i]!.text.replace(/:$/, '')
      blocks.push({ kind: 'heading', text: title })
      i++
    }
    const start = i
    while (i < lines.length && !headings[i]) i++
    const section = lines.slice(start, i)
    const lostBullets =
      !hasBullets &&
      BEFORE_LIST.test(title) &&
      section.length > 1 &&
      section.every((line) => line.text.length <= 400)
    for (const line of section) add(line, line.bullet || lostBullets)
  }
  return blocks
}
