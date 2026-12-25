/** The site a link goes to, to show next to it: "jobs.example.com". */
export const linkHost = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** Some links come from email bodies, so only plain web links are ever made clickable. */
export const isWebLink = (url: string) => {
  try {
    return ['http:', 'https:'].includes(new URL(url).protocol)
  } catch {
    return false
  }
}

/** What someone typed as a full link, or null: "github.com/me" gets the https:// it lacks. */
export const typedLink = (text: string) => {
  const typed = text.trim()
  const link = /^[a-z][a-z\d+.-]*:/i.test(typed) ? typed : `https://${typed}`
  return isWebLink(link) && linkHost(link).includes('.') && !/\s/.test(typed) ? link : null
}
