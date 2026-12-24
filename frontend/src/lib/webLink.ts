/** The site a link goes to, to show next to it: "jobs.example.com". */
export const linkHost = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** Links come from email bodies, so only plain web links are ever made clickable. */
export const isWebLink = (url: string) => {
  try {
    return ['http:', 'https:'].includes(new URL(url).protocol)
  } catch {
    return false
  }
}
