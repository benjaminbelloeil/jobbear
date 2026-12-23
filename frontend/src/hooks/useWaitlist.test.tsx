import { fireEvent, screen } from '@testing-library/react'

import WaitlistForm, { type WaitlistPass } from '../components/landing/WaitlistForm'
import { renderWithProviders } from '../test/utils'
import { useWaitlist, WAITLIST_URL } from './useWaitlist'

const PASSES: WaitlistPass[] = [
  { value: 'hunt', name: 'Hunt Pass', founding: '$9', days: 30 },
  { value: 'season', name: 'Season Pass', founding: '$19', days: 90 },
]

function Waitlist() {
  const { status, onSubmit } = useWaitlist()
  return <WaitlistForm passes={PASSES} status={status} onSubmit={onSubmit} />
}

function submit(email = 'me@example.com') {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } })
  fireEvent.click(screen.getByRole('button', { name: 'Tell me when it opens' }))
}

function sentBody(fetchMock: ReturnType<typeof vi.fn>) {
  const [url, init] = fetchMock.mock.calls[0] ?? []
  return { url, body: JSON.parse(String((init as RequestInit | undefined)?.body)) as unknown }
}

describe('useWaitlist', () => {
  it('posts the email, the chosen pass and the empty honeypot, then shows the success state', async () => {
    const fetchMock = vi.fn(async () => new Response('{"ok":true}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(<Waitlist />)

    fireEvent.click(screen.getByRole('radio', { name: /Hunt Pass/ }))
    submit('  me@example.com ')

    expect(await screen.findByText('You’re on the list')).toBeInTheDocument()
    expect(sentBody(fetchMock)).toEqual({
      url: WAITLIST_URL,
      body: { email: 'me@example.com', pass: 'hunt', website: '' },
    })
  })

  it('defaults to the Season Pass', async () => {
    const fetchMock = vi.fn(async () => new Response('{"ok":true}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(<Waitlist />)

    submit()

    await screen.findByText('You’re on the list')
    expect(sentBody(fetchMock).body).toMatchObject({ pass: 'season' })
  })

  it('shows the error state when the server refuses, and lets you try again', async () => {
    let answer = 500
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: answer })),
    )
    renderWithProviders(<Waitlist />)

    submit()
    expect(await screen.findByText(/didn’t go through, and nothing was saved/)).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true')

    answer = 200
    fireEvent.click(screen.getByRole('button', { name: 'Tell me when it opens' }))
    expect(await screen.findByText('You’re on the list')).toBeInTheDocument()
  })

  it('shows the error state when the network fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))),
    )
    renderWithProviders(<Waitlist />)

    submit()
    expect(await screen.findByText(/didn’t go through, and nothing was saved/)).toBeInTheDocument()
  })

  it('sends one request even if the button is pressed twice', async () => {
    let answer: (response: Response) => void = () => {}
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          answer = resolve
        }),
    )
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(<Waitlist />)

    submit()
    const button = await screen.findByRole('button', { name: /Saving/ })
    fireEvent.click(button)
    fireEvent.submit(button.closest('form')!)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    answer(new Response('{"ok":true}', { status: 200 }))
    expect(await screen.findByText('You’re on the list')).toBeInTheDocument()
  })

  it('keeps the honeypot out of reach: hidden from screen readers and from Tab', () => {
    vi.stubGlobal('fetch', vi.fn())
    const { container } = renderWithProviders(<Waitlist />)

    const honeypot = container.querySelector('input[name="website"]')
    expect(honeypot).toHaveAttribute('tabindex', '-1')
    expect(honeypot?.closest('[aria-hidden="true"]')).not.toBeNull()
    expect(screen.queryByRole('textbox', { name: 'Website' })).toBeNull()
  })
})
