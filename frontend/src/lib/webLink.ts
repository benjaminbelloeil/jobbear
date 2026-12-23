/** Links come from email bodies, so only plain web links are ever made clickable. */
export const isWebLink = (url: string) => {
  try {
    return ['http:', 'https:'].includes(new URL(url).protocol)
  } catch {
    return false
  }
}
