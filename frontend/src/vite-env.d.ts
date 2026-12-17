/// <reference types="vite/client" />

// The build-time variables the frontend reads. Vite inlines them when it builds, so changing
// one means rebuilding (they are not read at runtime).
interface ImportMetaEnv {
  /** Where the API lives, e.g. http://localhost:8000. Ignored in a demo build. */
  readonly VITE_API_URL?: string
  /** "true" builds the public demo: sample data, no login, no API calls. */
  readonly VITE_DEMO?: string
  /** Optional: where the hosted demo lives, for "Try the demo" on a real build's login page. */
  readonly VITE_DEMO_URL?: string
  /** Optional: Sentry DSN for crash reports. Unset = Sentry is never loaded (errorTracking.ts). */
  readonly VITE_SENTRY_DSN?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
