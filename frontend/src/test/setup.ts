import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'

// The first test to open a lazy-loaded page also waits for its import, which can take over
// the default second when the machine is busy.
configure({ asyncUtilTimeout: 4000 })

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
