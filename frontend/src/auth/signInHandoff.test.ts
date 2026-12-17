import { tokenStorage } from '../api/client'
import { announceSignIn, listenForSignIn, sessionReadableSoon } from './signInHandoff'

// Two "tabs" in one test: BroadcastChannel delivers between two channel objects with the
// same name in the same page, just as it does between two real tabs.

const SECRET = 'jwt-secret-value'

describe('sign-in handoff over BroadcastChannel', () => {
  it('reports nobody took over when no tab is waiting', async () => {
    expect(await announceSignIn(50)).toBe(false)
  })

  it('reports a takeover when a waiting tab picks up', async () => {
    const pickUp = vi.fn(() => Promise.resolve(true))
    const stop = listenForSignIn(pickUp)

    expect(await announceSignIn(1000)).toBe(true)
    expect(pickUp).toHaveBeenCalledOnce()
    stop()
  })

  it('reports nobody took over when the waiting tab cannot read the session', async () => {
    // "Keep me signed in" off: the session is in the other tab's sessionStorage only.
    const pickUp = vi.fn(() => Promise.resolve(false))
    const stop = listenForSignIn(pickUp)

    expect(await announceSignIn(150)).toBe(false)
    expect(pickUp).toHaveBeenCalledOnce()
    stop()
  })

  it('stops hearing announcements once stopped', async () => {
    const pickUp = vi.fn(() => Promise.resolve(true))
    listenForSignIn(pickUp)()

    expect(await announceSignIn(100)).toBe(false)
    expect(pickUp).not.toHaveBeenCalled()
  })

  it('still answers if the waiting tab goes into the app while picking up', async () => {
    // Picking up makes /login redirect and unmount (stop) before the answer goes out.
    let release: ((value: boolean) => void) | undefined
    const stop = listenForSignIn(
      () =>
        new Promise<boolean>((resolve) => {
          release = resolve
        }),
    )
    const answer = announceSignIn(1000)
    await vi.waitFor(() => expect(release).toBeDefined())
    stop()
    release?.(true)

    expect(await answer).toBe(true)
  })

  it('never puts the token on the channel', async () => {
    tokenStorage.set(SECRET)
    const posted: unknown[] = []
    const original = BroadcastChannel.prototype.postMessage
    vi.spyOn(BroadcastChannel.prototype, 'postMessage').mockImplementation(function (
      this: BroadcastChannel,
      message: unknown,
    ) {
      posted.push(message)
      original.call(this, message)
    })
    const stop = listenForSignIn(() => sessionReadableSoon())

    expect(await announceSignIn(1000)).toBe(true)
    expect(posted).toHaveLength(2) // the announcement and the answer
    expect(JSON.stringify(posted)).not.toContain(SECRET)
    stop()
  })
})

describe('sign-in handoff without BroadcastChannel (storage-event fallback)', () => {
  // jsdom only fires `storage` events in OTHER windows, so the test plays the other tab:
  // it reads what this tab wrote and dispatches the event a real second tab would get.
  function written(): { type: string; id: string }[] {
    return vi
      .mocked(Storage.prototype.setItem)
      .mock.calls.filter(([key]) => key === 'jobbear.auth-signal')
      .map(([, value]) => JSON.parse(value) as { type: string; id: string })
  }
  function deliver(message: { type: string; id: string }) {
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: 'jobbear.auth-signal',
        newValue: JSON.stringify(message),
      }),
    )
  }

  beforeEach(() => {
    vi.stubGlobal('BroadcastChannel', undefined)
    vi.spyOn(Storage.prototype, 'setItem')
  })

  it('announces through localStorage and hears the answer through a storage event', async () => {
    const answer = announceSignIn(1000)
    const [announcement] = written()
    expect(announcement?.type).toBe('signed-in')
    // The key is removed right after writing: nothing is left behind in storage.
    expect(localStorage.getItem('jobbear.auth-signal')).toBeNull()

    deliver({ type: 'picked-up', id: announcement?.id ?? '' })
    expect(await answer).toBe(true)
  })

  it('ignores an answer meant for another announcement', async () => {
    const answer = announceSignIn(100)
    deliver({ type: 'picked-up', id: 'someone-else' })
    expect(await answer).toBe(false)
  })

  it('answers when this tab can read the session, without sending the token', async () => {
    tokenStorage.set(SECRET)
    const stop = listenForSignIn(() => sessionReadableSoon())

    deliver({ type: 'signed-in', id: 'abc' })

    await vi.waitFor(() =>
      expect(written()).toContainEqual(expect.objectContaining({ type: 'picked-up', id: 'abc' })),
    )
    expect(JSON.stringify(written())).not.toContain(SECRET)
    stop()
  })
})

describe('sessionReadableSoon', () => {
  it('is true right away when a session is stored', async () => {
    tokenStorage.set(SECRET)
    expect(await sessionReadableSoon(10)).toBe(true)
  })

  it('waits for a session that arrives a moment later', async () => {
    const readable = sessionReadableSoon(500)
    setTimeout(() => tokenStorage.set(SECRET), 20)
    expect(await readable).toBe(true)
  })

  it('gives up when no session shows up', async () => {
    expect(await sessionReadableSoon(30)).toBe(false)
  })
})
