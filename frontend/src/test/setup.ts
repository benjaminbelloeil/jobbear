import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'

// jsdom doesn't lay out pages, so it has no scrollIntoView; the Select menu calls it.
Element.prototype.scrollIntoView = () => {}

// Every test starts logged out, in a real (non-demo) build, with no fetch mock left over.
afterEach(() => {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
