/*
 * Talking to JobBear. The extension makes up a random key and keeps it in this browser. JobBear
 * only ever gets its hash, from its own website while you are signed in (site.js). The key can
 * save jobs, undo one just saved and check for ones you have; it can't read your emails, notes or resumes.
 */
import { JOBBEAR } from './job.js'

const API = 'https://api.jobbear.org'

/** Where JobBear is: its website and its API. Different if you host it yourself. */
export const addresses = () => chrome.storage.sync.get({ address: JOBBEAR, api: API })

const readKey = async () => (await chrome.storage.local.get('key')).key

/** The key's SHA-256: what the Connect page passes on. Makes the key the first time. */
export async function keyHash() {
  let key = await readKey()
  if (!key) {
    key = hex(crypto.getRandomValues(new Uint8Array(32)))
    await chrome.storage.local.set({ key })
  }
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))))
}

const hex = (bytes) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')

/*
 * `offer`: may the website connect this browser by itself? Yes when it was just installed or you
 * pressed Connect. No once it is connected, so a Disconnect lasts until you connect it again.
 */
export const readOffer = async () => (await chrome.storage.local.get({ offer: true })).offer

/** Start over with a new key: the old one may belong to another account. */
export async function offerNewKey() {
  await ask('DELETE', '/me').catch(() => {})
  await chrome.storage.local.remove('key')
  await chrome.storage.local.set({ offer: true })
}

export const connectionMade = () => chrome.storage.local.set({ offer: false })

/** Without an answer the key is still gone from here, and nobody else ever had it. */
export async function disconnect() {
  await ask('DELETE', '/me').catch(() => {})
  await chrome.storage.local.set({ offer: false })
  await chrome.storage.local.remove('key')
}

/** status 0: no answer. 401: not connected. */
export class JobBearError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export async function ask(method, path, body) {
  const key = await readKey()
  if (!key) throw new JobBearError(401, 'The extension isn’t connected.')
  const { api } = await addresses()
  let response
  try {
    response = await fetch(`${api}/extension${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        ...(body && { 'Content-Type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
    })
  } catch {
    throw new JobBearError(0, 'Can’t reach JobBear. Check your connection and try again.')
  }
  if (response.status === 204) return null
  const answer = await response.json().catch(() => null)
  if (response.ok) return answer
  throw new JobBearError(
    response.status,
    typeof answer?.detail === 'string'
      ? answer.detail
      : 'JobBear couldn’t do that. Check the details and try again.',
  )
}
