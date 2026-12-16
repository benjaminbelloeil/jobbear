import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'

// Every test starts logged out, in a real (non-demo) build, with no fetch mock left over.
afterEach(() => {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
