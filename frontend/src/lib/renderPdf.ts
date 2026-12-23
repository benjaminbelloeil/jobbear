// Tall enough for any resume page; stops a strange file from asking for a giant canvas.
const MAX_PIXELS_HIGH = 5000

/**
 * Draw one page of a PDF. pdf.js is large, so it only loads when a page is first drawn.
 * The file never leaves the browser: pdf.js reads it here, in a worker.
 */
export async function renderPdfPage(file: Blob, pageNumber: number, width: number) {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ])
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  try {
    const pdf = await task.promise
    const page = await pdf.getPage(pageNumber)
    const size = page.getViewport({ scale: 1 })
    const pixels = width * Math.min(window.devicePixelRatio || 1, 2)
    const scale = Math.min(pixels / size.width, MAX_PIXELS_HIGH / size.height)
    const viewport = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.floor(viewport.width)
    canvas.height = Math.floor(viewport.height)
    await page.render({ canvas, viewport }).promise
    return { canvas, pages: pdf.numPages }
  } finally {
    void task.destroy()
  }
}
