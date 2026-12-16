import { fireEvent, screen, waitFor } from '@testing-library/react'

import { tokenStorage } from '../../api/client'
import { queryKeys } from '../../api/queryKeys'
import { makeApplication } from '../../test/fixtures'
import { makeQueryClient, mockFetch, renderWithProviders } from '../../test/utils'
import StatusChangePanel from './StatusChangePanel'

async function pick(label: RegExp, option: string) {
  fireEvent.click(screen.getByRole('combobox', { name: label }))
  fireEvent.click(await screen.findByRole('option', { name: option }))
}

describe('StatusChangePanel', () => {
  beforeEach(() => tokenStorage.set('t'))

  it('offers only the moves the rules allow', () => {
    renderWithProviders(<StatusChangePanel app={makeApplication({ status: 'OFFER' })} />)
    fireEvent.click(screen.getByRole('combobox', { name: /New status/ }))
    const options = screen.getAllByRole('option').map((o) => o.textContent)
    expect(options).toEqual(['Accepted', 'Rejected', 'Ghosted', 'Withdrawn'])
  })

  it('sends the change and refreshes the application, its history and the stats', async () => {
    const fetchMock = mockFetch({
      'POST /applications/1/status': { body: makeApplication({ status: 'OA' }) },
    })
    const client = makeQueryClient()
    client.setQueryData(queryKeys.stats.summary(), { total: 1 })
    client.setQueryData(queryKeys.applications.events(1), [])
    renderWithProviders(<StatusChangePanel app={makeApplication()} />, { client })

    await pick(/New status/, 'OA')
    fireEvent.change(screen.getByLabelText('Note (optional)'), {
      target: { value: ' Got the link ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save status' }))

    expect(await screen.findByText('Moved to OA.')).toBeInTheDocument()
    const [, init] = fetchMock.mock.calls[0]!
    expect(JSON.parse(String(init?.body))).toEqual({ to_status: 'OA', note: 'Got the link' })
    expect(client.getQueryState(queryKeys.stats.summary())?.isInvalidated).toBe(true)
    expect(client.getQueryState(queryKeys.applications.events(1))?.isInvalidated).toBe(true)
    expect(client.getQueryData(queryKeys.applications.detail(1))).toMatchObject({ status: 'OA' })
  })

  it('shows the server’s message when it refuses the move (422)', async () => {
    mockFetch({
      'POST /applications/1/status': {
        status: 422,
        body: { detail: 'Cannot move from APPLIED to OA' },
      },
    })
    renderWithProviders(<StatusChangePanel app={makeApplication()} />)
    await pick(/New status/, 'OA')
    fireEvent.click(screen.getByRole('button', { name: 'Save status' }))
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Cannot move from APPLIED to OA'),
    )
  })

  it('asks for a status instead of sending an empty one', () => {
    const fetchMock = mockFetch({})
    renderWithProviders(<StatusChangePanel app={makeApplication()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Save status' }))
    expect(screen.getByText('Choose where it moves to.')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('StatusChangePanel (demo build)', () => {
  it('changes the status in the in-memory demo data, never calling the API', async () => {
    vi.stubEnv('VITE_DEMO', 'true')
    const fetchMock = mockFetch({})
    const { demoApi } = await import('../../sample/demoApi')
    const app = demoApi.application(6) // a sample application in APPLIED
    renderWithProviders(<StatusChangePanel app={app} />)
    await pick(/New status/, 'OA')
    fireEvent.click(screen.getByRole('button', { name: 'Save status' }))
    expect(await screen.findByText('Moved to OA.')).toBeInTheDocument()
    expect(demoApi.application(6).status).toBe('OA')
    expect(demoApi.events(6).at(-1)).toMatchObject({ from_status: 'APPLIED', to_status: 'OA' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
