/**
 * POST /api/waitlist: save a founding-price reservation (6.10b).
 *
 * Runs in the Cloudflare Worker that serves jobbear.org and writes to D1 (Cloudflare's
 * SQLite). Body: `{ "email": "...", "pass": "hunt" | "season" }`.
 *
 * - The same email twice is one row (`ON CONFLICT DO NOTHING` on the email primary key).
 * - A repeat answers exactly like a first signup, so the form can't be used to find out
 *   whether someone is on the list.
 * - `website` is a honeypot: the field is hidden from people, so a filled-in value means a
 *   bot. It gets a normal "ok" (so it doesn't learn to adapt) and nothing is saved.
 */

/** The slice of Cloudflare's D1 binding this code uses, so no extra types package is needed. */
export interface D1Like {
  prepare(query: string): { bind(...values: unknown[]): { run(): Promise<unknown> } }
}

export const WAITLIST_PASSES = ['hunt', 'season'] as const
export type WaitlistPassValue = (typeof WAITLIST_PASSES)[number]

export interface Signup {
  email: string
  pass: WaitlistPassValue
}

/** RFC 5321 caps an address at 254 characters in practice; anything longer isn't real. */
const MAX_EMAIL_LENGTH = 254
/** A real signup is under 200 bytes; refuse big bodies before parsing them. */
const MAX_BODY_BYTES = 2_048
/** Deliberately loose: one @, something on both sides, a dot in the domain, no spaces. */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const INSERT_SIGNUP =
  'INSERT INTO waitlist (email, pass, created_at) VALUES (?1, ?2, ?3) ON CONFLICT(email) DO NOTHING'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The signup in `body`, normalized (trimmed, lowercased email), or null if it isn't one. */
export function parseSignup(body: unknown): Signup | null {
  if (!isRecord(body)) return null
  const { email, pass } = body
  if (typeof email !== 'string' || typeof pass !== 'string') return null
  const normalized = email.trim().toLowerCase()
  if (normalized.length > MAX_EMAIL_LENGTH || !EMAIL_SHAPE.test(normalized)) return null
  if (!(WAITLIST_PASSES as readonly string[]).includes(pass)) return null
  return { email: normalized, pass: pass as WaitlistPassValue }
}

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  })
}

export async function handleWaitlist(
  request: Request,
  db: D1Like,
  now: Date = new Date(),
): Promise<Response> {
  if (request.method !== 'POST') {
    return json({ error: 'Use POST.' }, 405, { Allow: 'POST' })
  }
  if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BODY_BYTES) {
    return json({ error: 'That request is too large.' }, 413)
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return json({ error: 'Send JSON: {"email": "...", "pass": "hunt" | "season"}.' }, 400)
  }

  if (isRecord(body) && typeof body.website === 'string' && body.website.trim() !== '') {
    return json({ ok: true }, 200)
  }

  const signup = parseSignup(body)
  if (signup === null) {
    return json({ error: 'Check the email address and pick a pass.' }, 422)
  }

  await db.prepare(INSERT_SIGNUP).bind(signup.email, signup.pass, now.toISOString()).run()
  return json({ ok: true }, 200)
}
