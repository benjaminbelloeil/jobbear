/*
 * Demo mode: one switch, decided at build time.
 *
 *   VITE_DEMO=true npm run build   → the public demo: every page runs on sample/data.ts,
 *                                    there is no login and nothing calls the API.
 *   npm run build (flag unset)      → the real app: pages read the API and need a login.
 *
 * Why a build flag and not a runtime check (e.g. "is the API reachable?"): the demo is a
 * static site with no backend at all, so it must never try to log in or fetch. Vite inlines
 * `import.meta.env.VITE_DEMO` at build time, so a demo build is the same code with the
 * switch flipped, and nothing has to guess.
 *
 * It's a function rather than a constant so tests can flip it with vi.stubEnv.
 */
export function isDemo(): boolean {
  return import.meta.env.VITE_DEMO === 'true'
}
