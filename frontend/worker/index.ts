/**
 * The Cloudflare Worker behind jobbear.org.
 *
 * Static files (the built app in dist/) are served by Cloudflare directly. wrangler.toml's
 * `run_worker_first = ["/api/*"]` means only API paths reach this code, so the site keeps
 * working even if this script has a bug.
 */
import { handleWaitlist, type D1Like } from './waitlist'

interface Env {
  /** The built frontend (dist/), bound by `[assets] binding = "ASSETS"`. */
  ASSETS: { fetch(request: Request): Promise<Response> }
  /** The waitlist database, bound by `[[d1_databases]] binding = "DB"`. */
  DB: D1Like
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url)
    if (pathname === '/api/waitlist') return handleWaitlist(request, env.DB)
    if (pathname.startsWith('/api/')) {
      return new Response(JSON.stringify({ error: 'Not found.' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    return env.ASSETS.fetch(request)
  },
}
