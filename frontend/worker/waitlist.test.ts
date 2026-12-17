import { handleWaitlist, parseSignup, type D1Like } from './waitlist'

/** A fake D1 that keeps rows by email, the way the real primary key does. */
function fakeDb() {
  const rows = new Map<string, { pass: string; created_at: string }>()
  const queries: string[] = []
  const db: D1Like = {
    prepare(query) {
      queries.push(query)
      return {
        bind: (email, pass, createdAt) => ({
          run: async () => {
            const key = String(email)
            if (!rows.has(key)) rows.set(key, { pass: String(pass), created_at: String(createdAt) })
            return {}
          },
        }),
      }
    },
  }
  return { db, rows, queries }
}

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request('https://jobbear.org/api/waitlist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

const NOW = new Date('2026-12-17T10:00:00Z')

describe('parseSignup', () => {
  it('trims and lowercases the email', () => {
    expect(parseSignup({ email: '  Me@Example.COM ', pass: 'season' })).toEqual({
      email: 'me@example.com',
      pass: 'season',
    })
  })

  it.each([
    ['no @', { email: 'me.example.com', pass: 'hunt' }],
    ['no domain dot', { email: 'me@example', pass: 'hunt' }],
    ['a space', { email: 'me @example.com', pass: 'hunt' }],
    ['an unknown pass', { email: 'me@example.com', pass: 'lifetime' }],
    ['a missing pass', { email: 'me@example.com' }],
    ['a non-string email', { email: 42, pass: 'hunt' }],
    ['a list', ['me@example.com', 'hunt']],
    ['an email too long to be real', { email: `${'a'.repeat(250)}@x.io`, pass: 'hunt' }],
  ])('rejects %s', (_case, body) => {
    expect(parseSignup(body)).toBeNull()
  })
})

describe('handleWaitlist', () => {
  it('saves a signup with its pass and time', async () => {
    const { db, rows } = fakeDb()
    const response = await handleWaitlist(post({ email: 'me@example.com', pass: 'hunt' }), db, NOW)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
    expect(rows.get('me@example.com')).toEqual({ pass: 'hunt', created_at: NOW.toISOString() })
  })

  it('counts the same email once and answers the same both times', async () => {
    const { db, rows } = fakeDb()
    const first = await handleWaitlist(post({ email: 'me@example.com', pass: 'hunt' }), db, NOW)
    const again = await handleWaitlist(post({ email: 'ME@example.com', pass: 'season' }), db, NOW)

    expect(rows.size).toBe(1)
    // First choice kept: a repeat can't change someone's reservation.
    expect(rows.get('me@example.com')?.pass).toBe('hunt')
    expect(again.status).toBe(first.status)
    expect(await again.json()).toEqual(await first.json())
  })

  it('uses a parameterized insert that ignores duplicates', async () => {
    const { db, queries } = fakeDb()
    await handleWaitlist(post({ email: 'me@example.com', pass: 'hunt' }), db, NOW)
    expect(queries[0]).toContain('VALUES (?1, ?2, ?3)')
    expect(queries[0]).toContain('ON CONFLICT(email) DO NOTHING')
  })

  it('answers ok to a bot that fills the hidden field, and saves nothing', async () => {
    const { db, rows } = fakeDb()
    const response = await handleWaitlist(
      post({ email: 'bot@example.com', pass: 'hunt', website: 'https://spam.example' }),
      db,
      NOW,
    )
    expect(response.status).toBe(200)
    expect(rows.size).toBe(0)
  })

  it('refuses an invalid signup with 422', async () => {
    const { db, rows } = fakeDb()
    const response = await handleWaitlist(post({ email: 'nope', pass: 'hunt' }), db, NOW)
    expect(response.status).toBe(422)
    expect(rows.size).toBe(0)
  })

  it('refuses a body that is not JSON with 400', async () => {
    const { db } = fakeDb()
    const response = await handleWaitlist(post('email=me@example.com'), db, NOW)
    expect(response.status).toBe(400)
  })

  it('refuses a large body before reading it', async () => {
    const { db, rows } = fakeDb()
    const response = await handleWaitlist(
      post({ email: 'me@example.com', pass: 'hunt' }, { 'Content-Length': '999999' }),
      db,
      NOW,
    )
    expect(response.status).toBe(413)
    expect(rows.size).toBe(0)
  })

  it('only accepts POST', async () => {
    const { db } = fakeDb()
    const response = await handleWaitlist(new Request('https://jobbear.org/api/waitlist'), db, NOW)
    expect(response.status).toBe(405)
    expect(response.headers.get('Allow')).toBe('POST')
  })

  it('is never cached', async () => {
    const { db } = fakeDb()
    const response = await handleWaitlist(post({ email: 'me@example.com', pass: 'hunt' }), db, NOW)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  })
})
