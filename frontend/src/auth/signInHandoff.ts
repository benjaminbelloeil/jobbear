import { tokenStorage } from '../api/client'

/*
 * Cross-tab sign-in handoff.
 *
 * The problem: you ask for a link on /login, then click it in your email. Browsers always
 * open an email link in a NEW tab (a web page can't make a link reuse an existing tab), so
 * the new tab signs in and the /login tab you started from just sits there.
 *
 * The fix, a two-message handshake between tabs of the same site:
 *   1. The new tab (/auth/verify) stores the session, then announces "signed-in".
 *   2. A waiting /login tab hears it, checks that it can read the session the normal way
 *      (tokenStorage), and if so answers "picked-up" and goes into the app.
 *   3. If the new tab hears "picked-up" quickly, it says "you can close this tab".
 *      Otherwise (no other tab, another device, or a tab that can't see the session) it
 *      opens the app itself, exactly like before.
 *
 * The messages never carry the token, only "something happened" and a random id to pair an
 * answer with its question. Each tab reads the token from storage itself.
 *
 * When does a /login tab NOT pick up? When "Keep me signed in" was off: the session is
 * then kept in sessionStorage, which belongs to one tab only, so the waiting tab can't read
 * it. That's the point of that setting, so we don't work around it; the new tab just
 * carries on into the app.
 *
 * Transport: BroadcastChannel (every current browser). Older browsers without it get the
 * same messages through a localStorage key and the `storage` event, which other tabs of
 * the site receive when the key changes.
 */

const CHANNEL = 'jobbear.auth'
const SIGNAL_KEY = 'jobbear.auth-signal'

type Message = { type: 'signed-in' | 'picked-up'; id: string }

interface Transport {
  post(message: Message): void
  close(): void
}

function isMessage(value: unknown): value is Message {
  const m = value as Partial<Message> | null
  return (
    typeof m === 'object' &&
    m !== null &&
    (m.type === 'signed-in' || m.type === 'picked-up') &&
    typeof m.id === 'string'
  )
}

function openTransport(onMessage: (message: Message) => void): Transport {
  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel(CHANNEL)
    channel.onmessage = (event: MessageEvent) => {
      if (isMessage(event.data)) onMessage(event.data)
    }
    return { post: (message) => channel.postMessage(message), close: () => channel.close() }
  }

  // Fallback: write the message to localStorage. Other tabs get a `storage` event (the tab
  // that wrote it doesn't). The timestamp makes every write a change, even a repeated one.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== SIGNAL_KEY || !event.newValue) return
    try {
      const data: unknown = JSON.parse(event.newValue)
      if (isMessage(data)) onMessage(data)
    } catch {
      // Not ours, or half-written: ignore.
    }
  }
  window.addEventListener('storage', onStorage)
  return {
    post: (message) => {
      try {
        localStorage.setItem(SIGNAL_KEY, JSON.stringify({ ...message, at: Date.now() }))
        localStorage.removeItem(SIGNAL_KEY)
      } catch {
        // Storage blocked: no handoff, each tab behaves on its own.
      }
    },
    close: () => window.removeEventListener('storage', onStorage),
  }
}

function randomId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

/** How long the new tab waits for a waiting tab to answer before opening the app itself. */
export const ANSWER_WAIT_MS = 800

/**
 * Called by /auth/verify after it stored the session. Resolves true if another tab took
 * over (this tab can be closed), false if nobody answered in time.
 */
export function announceSignIn(waitMs = ANSWER_WAIT_MS): Promise<boolean> {
  return new Promise((resolve) => {
    const id = randomId()
    // Answers arrive asynchronously, so finish() never runs before `timer` is set.
    const transport = openTransport((message) => {
      if (message.type === 'picked-up' && message.id === id) finish(true)
    })
    const timer = setTimeout(() => finish(false), waitMs)
    function finish(pickedUp: boolean) {
      clearTimeout(timer)
      transport.close()
      resolve(pickedUp)
    }
    transport.post({ type: 'signed-in', id })
  })
}

/**
 * Resolves true as soon as this tab can read a session, false after `waitMs`.
 *
 * Why wait at all: the announcement and the storage write travel separately between tabs,
 * and the message can arrive a moment before the stored token is visible here.
 */
export function sessionReadableSoon(waitMs = 400): Promise<boolean> {
  if (tokenStorage.get() !== null) return Promise.resolve(true)
  return new Promise((resolve) => {
    const stop = tokenStorage.subscribe(() => {
      if (tokenStorage.get() !== null) finish(true)
    })
    const timer = setTimeout(() => finish(false), waitMs)
    function finish(readable: boolean) {
      clearTimeout(timer)
      stop()
      resolve(readable)
    }
  })
}

/**
 * Called by /login while it waits. When another tab announces a sign-in, `pickUp` decides
 * whether this tab takes over (true: we answer so the other tab can step back). Returns a
 * function that stops listening.
 */
export function listenForSignIn(pickUp: () => Promise<boolean>): () => void {
  // Picking up usually makes /login redirect, which unmounts it and calls stop() before the
  // answer is sent. So stop() only stops hearing new announcements; an answer already on its
  // way still goes out, and the channel closes after it.
  let stopped = false
  let pending = 0
  const transport = openTransport((message) => {
    if (stopped || message.type !== 'signed-in') return
    pending += 1
    void pickUp().then((tookOver) => {
      if (tookOver) transport.post({ type: 'picked-up', id: message.id })
      pending -= 1
      if (stopped && pending === 0) transport.close()
    })
  })
  return () => {
    stopped = true
    if (pending === 0) transport.close()
  }
}
