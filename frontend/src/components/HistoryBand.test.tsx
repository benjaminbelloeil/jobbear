import { fireEvent, screen, waitFor } from '@testing-library/react'

import { tokenStorage } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import ApplicationDetail from '../pages/ApplicationDetail'
import { makeApplication } from '../test/fixtures'
import { makeQueryClient, mockFetch, renderWithProviders } from '../test/utils'
import type { StatusEvent } from '../types'
import HistoryBand from './HistoryBand'
import { Route, Routes } from 'react-router-dom'

function makeEvent(overrides: Partial<StatusEvent>): StatusEvent {
  return {
    id: 1,
    application_id: 1,
    from_status: null,
    to_status: 'APPLIED',
    source: 'MANUAL',
    occurred_at: '2026-12-01T09:00:00Z',
    note: null,
    email_id: null,
    undoes_id: null,
    ...overrides,
  }
}

const applied = makeEvent({})
const rejected = makeEvent({
  id: 2,
  from_status: 'APPLIED',
  to_status: 'REJECTED',
  source: 'EMAIL',
})
const undoOfRejected = makeEvent({
  id: 3,
  from_status: 'REJECTED',
  to_status: 'APPLIED',
  undoes_id: 2,
})
const undoButtons = () => screen.queryAllByRole('button', { name: /^Undo/ })

describe('HistoryBand', () => {
  beforeEach(() => tokenStorage.set('t'))

  it('offers to undo the latest change only', () => {
    const interview = makeEvent({ id: 3, from_status: 'REJECTED', to_status: 'INTERVIEWING' })
    renderWithProviders(<HistoryBand appId={1} events={[applied, rejected, interview]} />)
    expect(undoButtons().map((button) => button.textContent)).toEqual(['Undo: Interviewing'])
  })

  it('goes by the order changes were made, not by their dates', () => {
    // The email is older than the assessment, but it was read after it.
    const oa = makeEvent({ id: 2, from_status: 'APPLIED', to_status: 'OA' })
    const late = makeEvent({ id: 3, from_status: 'OA', to_status: 'REJECTED', source: 'EMAIL' })
    renderWithProviders(<HistoryBand appId={1} events={[applied, late, oa]} />)
    expect(undoButtons().map((button) => button.textContent)).toEqual(['Undo: Rejected'])
    // And the one marked as current is where the application is now.
    expect(screen.getByText('Rejected', { selector: '[aria-current]' })).toBeInTheDocument()
    expect(document.querySelectorAll('[aria-current]')).toHaveLength(1)
  })

  it('has nothing to undo on a new application, or after an undo', () => {
    const { unmount } = renderWithProviders(<HistoryBand appId={1} events={[applied]} />)
    expect(undoButtons()).toHaveLength(0)
    unmount()
    renderWithProviders(<HistoryBand appId={1} events={[applied, rejected, undoOfRejected]} />)
    expect(undoButtons()).toHaveLength(0)
    expect(screen.getByText('Undone')).toBeInTheDocument()
    expect(screen.getByText('You undid Rejected.')).toBeInTheDocument()
  })

  it('shows why the server refused', async () => {
    mockFetch({
      'POST /applications/1/events/2/undo': {
        status: 409,
        body: { detail: 'This change was already undone.' },
      },
    })
    renderWithProviders(<HistoryBand appId={1} events={[applied, rejected]} />)
    fireEvent.click(undoButtons()[0]!)
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('This change was already undone.'),
    )
    // The button may be gone after the refresh, so focus goes to the reason.
    expect(screen.getByRole('alert')).toHaveFocus()
  })

  it('sends one undo for a double click', async () => {
    const fetchMock = mockFetch({
      'POST /applications/1/events/2/undo': { body: makeApplication({ status: 'APPLIED' }) },
    })
    renderWithProviders(<HistoryBand appId={1} events={[applied, rejected]} />)
    const button = undoButtons()[0]!
    fireEvent.click(button)
    fireEvent.click(button)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    await waitFor(() => expect(button).not.toHaveAttribute('aria-busy'))
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1)
  })
})

const page = (
  <Routes>
    <Route path="/applications/:id" element={<ApplicationDetail />} />
  </Routes>
)

describe('Undo on the application page', () => {
  it('restores the status in one click and refreshes what depends on it', async () => {
    tokenStorage.set('t')
    let undone = false
    const app = () => makeApplication({ status: undone ? 'APPLIED' : 'REJECTED' })
    const fetchMock = mockFetch({
      'GET /applications/1': () => ({ body: app() }),
      'GET /applications/1/events': () => ({
        body: undone ? [applied, rejected, undoOfRejected] : [applied, rejected],
      }),
      'GET /applications/1/links': { body: [] },
      'GET /resumes': { body: [] },
      'POST /applications/1/events/2/undo': () => {
        undone = true
        return { body: app() }
      },
    })
    const client = makeQueryClient()
    client.setQueryData(queryKeys.stats.summary(), { total: 1 })
    client.setQueryData(queryKeys.calendar.all, { events: [], questions: [] })
    renderWithProviders(page, { client, route: '/applications/1' })

    fireEvent.click(await screen.findByRole('button', { name: 'Undo: Rejected' }))

    const outcome = await screen.findByText('Back to Applied.')
    expect(outcome).toHaveFocus()
    expect(undoButtons()).toHaveLength(0)
    expect(client.getQueryData(queryKeys.applications.detail(1))).toMatchObject({
      status: 'APPLIED',
    })
    expect(client.getQueryState(queryKeys.stats.summary())?.isInvalidated).toBe(true)
    expect(client.getQueryState(queryKeys.calendar.all)?.isInvalidated).toBe(true)
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1)
  })

  it('forgets a failed undo once the status changes', async () => {
    tokenStorage.set('t')
    mockFetch({
      'GET /applications/1': { body: makeApplication({ status: 'REJECTED' }) },
      'GET /applications/1/events': { body: [applied, rejected] },
      'GET /applications/1/links': { body: [] },
      'GET /resumes': { body: [] },
      'POST /applications/1/events/2/undo': { status: 409, body: { detail: 'Not the latest.' } },
      'POST /applications/1/status': { body: makeApplication({ status: 'OA' }) },
    })
    renderWithProviders(page, { route: '/applications/1' })
    fireEvent.click(await screen.findByRole('button', { name: 'Undo: Rejected' }))
    expect(await screen.findByText('Not the latest.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('combobox', { name: /New status/ }))
    fireEvent.click(await screen.findByRole('option', { name: 'OA' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save status' }))

    expect(await screen.findByText('Moved to OA.')).toBeInTheDocument()
    expect(screen.queryByText('Not the latest.')).not.toBeInTheDocument()
  })

  it('works on the in-memory demo data, and asks about the email’s date', async () => {
    vi.stubEnv('VITE_DEMO', 'true')
    const fetchMock = mockFetch({})
    const { demoApi } = await import('../sample/demoApi')
    renderWithProviders(page, { route: '/applications/1' })

    fireEvent.click(await screen.findByRole('button', { name: 'Undo: Interviewing' }))

    expect(await screen.findByText(/Back to OA/)).toHaveTextContent('question on your Calendar')
    expect(demoApi.application(1)).toMatchObject({
      status: 'OA',
      last_activity_at: '2026-09-20T11:05:00Z',
    })
    const { events, questions } = demoApi.calendar()
    expect(events.some((item) => item.title === 'Technical screen')).toBe(false)
    expect(questions.find((item) => item.title === 'Technical screen')?.doubt).toBe('UNDONE')
    // The change before it is next in line.
    expect(screen.getByRole('button', { name: 'Undo: OA' })).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
