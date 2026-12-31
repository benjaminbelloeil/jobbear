const site = (url: string) => /^https?:\/\/(?:www\.)?([^/?#\s:]+)/i.exec(url)?.[1] ?? 'link'

/**
 * An email's text without the long tracking addresses that HTML emails turn into. Each link
 * becomes the site it goes to, so you still see where it leads.
 */
export function readableEmail(text: string) {
  return text
    .replace(/<(https?:\/\/[^<>]+)>/gi, (_, url: string) => `(${site(url)})`)
    .replace(/https?:\/\/[^\s<>()]{60,}/gi, (url) => `(${site(url)})`)
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
