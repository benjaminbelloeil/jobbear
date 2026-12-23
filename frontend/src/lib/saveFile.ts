/**
 * Save data as a file. Needed because a plain <a href> to the API can't send the sign-in
 * token: the app fetches the file itself, then hands it to the browser here.
 */
export function saveFile(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  URL.revokeObjectURL(url)
}
