// Tall enough for any resume page; stops a strange file from asking for a giant canvas.
const MAX_PIXELS_HIGH = 5000
const MAX_PAGES_READ = 20

/** pdf.js is large, so it only loads when a PDF is first read. */
async function openPdf(file: Blob) {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ])
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  return pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
}

/** The words in a PDF, read in the browser. A scan is a picture, so it gives "". */
export async function readPdfText(file: Blob) {
  const task = await openPdf(file)
  try {
    const pdf = await task.promise
    const pages: string[] = []
    for (let number = 1; number <= Math.min(pdf.numPages, MAX_PAGES_READ); number++) {
      const { items } = await (await pdf.getPage(number)).getTextContent()
      pages.push(
        items.map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : '')).join(''),
      )
    }
    return pages.join('\n').trim()
  } finally {
    void task.destroy()
  }
}

/**
 * Draw one page of a PDF.
 * The file never leaves the browser: pdf.js reads it here, in a worker.
 */
export async function renderPdfPage(file: Blob, pageNumber: number, width: number) {
  const task = await openPdf(file)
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
