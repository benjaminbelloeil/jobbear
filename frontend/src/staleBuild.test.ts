import { reloadIfStale, watchForMissingFiles } from './staleBuild'

watchForMissingFiles()

/** What Vite does when a page file can't be loaded: announce the error, then throw it. */
function missingFile() {
  const error = new Error('Failed to fetch dynamically imported module')
  window.dispatchEvent(Object.assign(new Event('vite:preloadError'), { payload: error }))
  return error
}

describe('reloadIfStale', () => {
  beforeEach(() => sessionStorage.clear())
  afterEach(() => vi.restoreAllMocks())

  it('reloads once, then lets the error page show', () => {
    const reload = vi.fn()
    expect(reloadIfStale(missingFile(), reload)).toBe(true)
    expect(reloadIfStale(missingFile(), reload)).toBe(false)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('reloads again for a later release', () => {
    sessionStorage.setItem('jobbear.reloaded-at', String(Date.now() - 61_000))
    expect(reloadIfStale(missingFile(), vi.fn())).toBe(true)
  })

  it('leaves an ordinary crash on the error page', () => {
    const reload = vi.fn()
    expect(reloadIfStale(new Error('x is undefined'), reload)).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })

  it('stays put when offline', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    expect(reloadIfStale(missingFile(), vi.fn())).toBe(false)
  })
})
