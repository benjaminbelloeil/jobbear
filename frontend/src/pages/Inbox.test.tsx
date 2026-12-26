import { fireEvent, screen, waitFor } from '@testing-library/react'

import { tokenStorage } from '../api/client'
import { makeApplication, makeEmail } from '../test/fixtures'
import { mockFetch, renderWithProviders } from '../test/utils'
import Inbox from './Inbox'

describe('Inbox', () => {
  beforeEach(() => tokenStorage.set('t'))

  it('lists the review queue from GET /emails/review', async () => {
    mockFetch({
      'GET /emails/review': {
        body: [makeEmail({ id: 1, subject: 'OA invite' }), makeEmail({ id: 2, subject: 'Hello' })],
      },
    })
    renderWithProviders(<Inbox />)
    expect(await screen.findByText('OA invite')).toBeInTheDocument()
    expect(screen.getByText('2 emails need a decision.')).toBeInTheDocument()
  })

  it('opens the whole email, as plain text', async () => {
    mockFetch({
      'GET /emails/review': { body: [makeEmail({ id: 1, subject: 'An update' })] },
      'GET /emails/1/body': { body: { body_text: 'Hi Alex,\n<b>We chose someone else.</b>' } },
    })
    renderWithProviders(<Inbox />)
    fireEvent.click(await screen.findByRole('button', { name: 'Read the whole email' }))
    const whole = await screen.findByRole('region', { name: 'Whole email: An update' })
    expect(whole).toHaveTextContent('<b>We chose someone else.</b>')
    fireEvent.click(screen.getByRole('button', { name: 'Show less' }))
    expect(whole).not.toBeInTheDocument()
  })

  it('warns about an unfinished application and links to where to finish it', async () => {
    let sent: { applied_at?: string; finished?: boolean } = {}
    mockFetch({
      'GET /emails/review': {
        body: [
          makeEmail({
            id: 1,
            classification: 'CONFIRMATION',
            company_guess: 'Nimbus',
            position_guess: 'Engineer',
            unfinished: true,
            finish_url: 'https://jobs.example.ai/post/1',
          }),
        ],
      },
      'POST /emails/1/application': (body) => {
        sent = body as typeof sent
        return { status: 201, body: makeEmail({ id: 1, application_id: 9 }) }
      },
    })
    renderWithProviders(<Inbox />)
    const link = await screen.findByRole('link', { name: /Finish application/ })
    expect(link).toHaveAttribute('href', 'https://jobs.example.ai/post/1')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    // The link is the sender's, so the site is named before anyone clicks.
    expect(screen.getByText('Goes to jobs.example.ai')).toBeInTheDocument()
    expect(screen.queryByText('Application received')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /I finished it/ }))
    const now = new Date()
    const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
      .map((part) => String(part).padStart(2, '0'))
      .join('-')
    await waitFor(() => expect(sent.applied_at).toBe(today))
    expect(sent.finished).toBe(true)
  })

  it.each([null, 5])('keeps an application to finish later (matched: %s)', async (matched) => {
    const sent: unknown[] = []
    const answer = (body: unknown) => {
      sent.push(body)
      return { body: makeEmail({ id: 1, application_id: 5 }) }
    }
    mockFetch({
      'GET /emails/review': {
        body: [
          makeEmail({
            id: 1,
            application_id: matched,
            classification: 'INTERVIEW_INVITE',
            company_guess: 'Nimbus',
            position_guess: 'Engineer',
            unfinished: true,
          }),
        ],
      },
      'GET /applications': {
        body: {
          items: [makeApplication({ id: 5, status: 'APPLIED' })],
          total: 1,
          page: 1,
          page_size: 100,
        },
      },
      'POST /emails/1/application': answer,
      'POST /emails/1/apply': answer,
    })
    renderWithProviders(<Inbox />)
    fireEvent.click(await screen.findByRole('button', { name: /finish it later/ }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({ finished: false })
    // The invite's own status would hide that the form comes first.
    if (matched) expect(sent[0]).toMatchObject({ to_status: null })
  })

  it.each([null, 'javascript:alert(1)'])('offers no button for the link %s', async (url) => {
    mockFetch({
      'GET /emails/review': { body: [makeEmail({ id: 1, unfinished: true, finish_url: url })] },
    })
    renderWithProviders(<Inbox />)
    expect(await screen.findByText(/Open the whole email to find the link/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Finish application/ })).not.toBeInTheDocument()
  })

  it('says so when the email can’t be opened', async () => {
    mockFetch({
      'GET /emails/review': { body: [makeEmail({ id: 1 })] },
      'GET /emails/1/body': { status: 404, body: { detail: 'gone' } },
    })
    renderWithProviders(<Inbox />)
    fireEvent.click(await screen.findByRole('button', { name: 'Read the whole email' }))
    expect(await screen.findByText(/Couldn’t open the email/)).toBeInTheDocument()
  })

  it('shows inbox zero when the queue is empty', async () => {
    mockFetch({ 'GET /emails/review': { body: [] } })
    renderWithProviders(<Inbox />)
    expect(await screen.findByText('Inbox zero. The bear approves.')).toBeInTheDocument()
  })
})

describe('Inbox actions', () => {
  beforeEach(() => tokenStorage.set('t'))

  const apps = {
    body: {
      items: [makeApplication({ id: 5, status: 'APPLIED', position: 'Data Engineer' })],
      total: 1,
      page: 1,
      page_size: 100,
    },
  }

  it('applies an email with the suggested status and removes its card', async () => {
    let sent: unknown
    mockFetch({
      // Like the real queue: once applied, the email is no longer in it.
      'GET /emails/review': () => ({
        body: sent ? [] : [makeEmail({ id: 1, subject: 'OA invite', application_id: 5 })],
      }),
      'GET /applications': apps,
      'POST /emails/1/apply': (body) => {
        sent = body
        return { body: makeEmail({ id: 1, reviewed_at: '2026-12-15T10:00:00Z' }) }
      },
    })
    renderWithProviders(<Inbox />)
    await screen.findByText('OA invite')
    // The OA invite suggests "Move to OA" once the matched application has loaded.
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: /Status/ })).toHaveTextContent('Move to OA'),
    )
    fireEvent.click(screen.getByRole('button', { name: /Apply to application/ }))
    await waitFor(() => expect(screen.queryByText('OA invite')).not.toBeInTheDocument())
    expect(sent).toEqual({ application_id: 5, to_status: 'OA' })
  })

  it('points an email from another company name at the job already saved', async () => {
    let sent: unknown
    mockFetch({
      'GET /emails/review': {
        body: [
          makeEmail({
            id: 1,
            company_guess: 'micro1',
            suggested_application_id: 5,
            classification: 'OA_INVITE',
          }),
        ],
      },
      'GET /applications': apps,
      'POST /emails/1/apply': (body) => {
        sent = body
        return { body: makeEmail({ id: 1, reviewed_at: '2026-12-15T10:00:00Z' }) }
      },
    })
    renderWithProviders(<Inbox />)
    expect(await screen.findByText(/it looks like the job you saved under/)).toHaveTextContent(
      /This email is from micro1/,
    )
    // Not a second application: adding a new one is only the other choice.
    expect(screen.queryByRole('button', { name: 'Add application' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Apply to application/ }))
    await waitFor(() => expect(sent).toEqual({ application_id: 5, to_status: 'OA' }))
  })

  it('offers to add an unmatched email as an application, filled in', async () => {
    let sent: unknown
    mockFetch({
      'GET /emails/review': () => ({
        body: sent ? [] : [makeEmail({ id: 2, subject: 'Hi there', company_guess: 'Nimbus Labs' })],
      }),
      'GET /applications': apps,
      'POST /emails/2/application': (body) => {
        sent = body
        return { status: 201, body: makeEmail({ id: 2, reviewed_at: '2026-12-15T10:00:00Z' }) }
      },
    })
    renderWithProviders(<Inbox />)
    expect(await screen.findByLabelText('Company')).toHaveValue('Nimbus Labs')
    // The email didn't say the role, so that is the one thing asked for.
    fireEvent.click(screen.getByRole('button', { name: 'Add application' }))
    expect(screen.getByText('Add the job title.')).toBeInTheDocument()
    expect(sent).toBeUndefined()

    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'Backend Engineer' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add application' }))
    await waitFor(() => expect(screen.queryByText('Hi there')).not.toBeInTheDocument())
    expect(sent).toMatchObject({ company: 'Nimbus Labs', position: 'Backend Engineer' })
  })

  it('can still link an unmatched email to an existing application', async () => {
    const fetchMock = mockFetch({
      'GET /emails/review': { body: [makeEmail({ id: 2, subject: 'Hi there' })] },
      'GET /applications': apps,
    })
    renderWithProviders(<Inbox />)
    fireEvent.click(await screen.findByRole('button', { name: /one I already have/ }))
    fireEvent.click(screen.getByRole('button', { name: /Apply to application/ }))
    expect(screen.getByText('Pick the application this email is about.')).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
  })

  it('waits for the AI instead of asking about an email it has not read', async () => {
    mockFetch({
      'GET /emails/review': {
        body: [makeEmail({ classification: null, confidence: null, processed_at: null })],
      },
      'GET /applications': apps,
    })
    renderWithProviders(<Inbox />)
    expect(await screen.findByText('Not read yet')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add application' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Do it myself' }))
    expect(screen.getByRole('button', { name: 'Add application' })).toBeInTheDocument()
  })

  it('dismisses an email', async () => {
    let dismissed = false
    mockFetch({
      'GET /emails/review': () => ({
        body: dismissed ? [] : [makeEmail({ id: 3, subject: 'Newsletter' })],
      }),
      'GET /applications': apps,
      'POST /emails/3/dismiss': () => {
        dismissed = true
        return { body: makeEmail({ id: 3, reviewed_at: '2026-12-15T10:00:00Z' }) }
      },
    })
    renderWithProviders(<Inbox />)
    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss' }))
    await waitFor(() => expect(screen.queryByText('Newsletter')).not.toBeInTheDocument())
  })

  it('treats a 409 from Sync now as "busy, try again", not an error', async () => {
    mockFetch({
      'GET /emails/review': { body: [] },
      'POST /emails/sync': { status: 409, body: { detail: 'Sync already running.' } },
    })
    renderWithProviders(<Inbox />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sync now' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Try again in a minute.')
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
  })

  it('reports what a sync did', async () => {
    mockFetch({
      'GET /emails/review': { body: [] },
      'POST /emails/sync': {
        body: {
          processed: 3,
          matched: 2,
          auto_updated: 1,
          needs_review: 1,
          errors: 0,
          stopped_early: false,
        },
      },
    })
    renderWithProviders(<Inbox />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sync now' }))
    expect(await screen.findByText(/Synced: 3 new emails, 2 matched/)).toBeInTheDocument()
  })

  it('explains a missing email when a sync finds nothing: spam is never forwarded', async () => {
    const address = 'u-abc123@in.jobbear.org'
    mockFetch({
      'GET /emails/review': { body: [] },
      'GET /forwarding': {
        body: { enabled: true, address, confirmation: null, last_email_at: '2026-12-25T16:40:00Z' },
      },
      'POST /emails/sync': {
        body: {
          processed: 0,
          matched: 0,
          auto_updated: 0,
          needs_review: 0,
          errors: 0,
          stopped_early: false,
        },
      },
    })
    renderWithProviders(<Inbox />)
    const button = await screen.findByRole('button', { name: 'Sync now' })
    expect(screen.queryByText('Missing an email?')).not.toBeInTheDocument()
    fireEvent.click(button)
    expect(await screen.findByRole('region', { name: 'Missing an email?' })).toHaveTextContent(
      address,
    )
    expect(screen.getByText('Synced. No new email has reached JobBear.')).toBeInTheDocument()
    expect(screen.getByText(/Moving the email to your inbox doesn’t send it/)).toBeInTheDocument()
  })

  it('says so when new mail could not be fetched, even if nothing was sorted', async () => {
    mockFetch({
      'GET /emails/review': { body: [] },
      'POST /emails/sync': {
        body: {
          processed: 0,
          matched: 0,
          auto_updated: 0,
          needs_review: 0,
          errors: 0,
          stopped_early: false,
          fetch_error: 'Gmail login expired.',
        },
      },
    })
    renderWithProviders(<Inbox />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sync now' }))
    expect(await screen.findByText(/couldn’t be fetched: Gmail login expired/)).toBeInTheDocument()
    expect(screen.queryByText(/No new email has reached/)).not.toBeInTheDocument()
  })

  it('says when emails are waiting because of the daily limit', async () => {
    mockFetch({
      'GET /emails/review': { body: [] },
      'POST /emails/sync': {
        body: {
          processed: 0,
          matched: 0,
          auto_updated: 0,
          needs_review: 0,
          errors: 0,
          stopped_early: false,
          over_limit: 4,
        },
      },
    })
    renderWithProviders(<Inbox />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sync now' }))
    expect(await screen.findByText(/4 emails are over today’s limit/)).toBeInTheDocument()
    expect(screen.queryByText(/No new email has reached/)).not.toBeInTheDocument()
  })

  it('shows the server’s reason when sync isn’t set up (503)', async () => {
    mockFetch({
      'GET /emails/review': { body: [] },
      'POST /emails/sync': { status: 503, body: { detail: 'GEMINI_API_KEY is not set' } },
    })
    renderWithProviders(<Inbox />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sync now' }))
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('GEMINI_API_KEY is not set'),
    )
  })
})

it('a dismiss failure shows even after an apply failure', async () => {
  tokenStorage.set('t')
  mockFetch({
    'GET /emails/review': { body: [makeEmail({ id: 4, subject: 'Hello', application_id: 5 })] },
    'GET /applications': {
      body: { items: [makeApplication({ id: 5 })], total: 1, page: 1, page_size: 100 },
    },
    'POST /emails/4/apply': {
      status: 422,
      body: { detail: 'Cannot move from APPLIED to APPLIED' },
    },
    'POST /emails/4/dismiss': { status: 500, body: { detail: 'Dismiss broke' } },
  })
  renderWithProviders(<Inbox />)
  fireEvent.click(await screen.findByRole('button', { name: /Apply to application/ }))
  await waitFor(() =>
    expect(screen.getAllByRole('alert').some((el) => el.textContent?.includes('Cannot move'))).toBe(
      true,
    ),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
  await waitFor(() =>
    expect(
      screen.getAllByRole('alert').some((el) => el.textContent?.includes('Dismiss broke')),
    ).toBe(true),
  )
})

describe('Inbox without a pass', () => {
  beforeEach(() => tokenStorage.set('t'))

  it('offers the free days instead of a sync that would be refused', async () => {
    mockFetch({
      'GET /emails/review': { body: [] },
      'GET /applications': { body: { items: [], total: 0, page: 1, page_size: 100 } },
      'GET /billing': {
        body: { state: 'free', trial_started_at: null, can_start_trial: true, purchases: [] },
      },
    })
    renderWithProviders(<Inbox />)
    expect(await screen.findByText('Let JobBear read your job email')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Start my 7 free days' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sync now' })).not.toBeInTheDocument()
  })
})
