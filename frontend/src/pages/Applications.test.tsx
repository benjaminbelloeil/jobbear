import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'

import { tokenStorage } from '../api/client'
import { makeApplication } from '../test/fixtures'
import { LocationProbe, mockFetch, renderWithProviders } from '../test/utils'
import ApplicationDetail from './ApplicationDetail'
import Applications from './Applications'

function renderPage(route = '/applications') {
  return renderWithProviders(
    <>
      <Routes>
        <Route path="/applications" element={<Applications />} />
        <Route path="/applications/:id" element={<ApplicationDetail />} />
      </Routes>
      <LocationProbe />
    </>,
    { route },
  )
}

const page = (items = [makeApplication()], total = items.length) => ({
  body: { items, total, page: 1, page_size: 25 },
})

describe('Applications (real API, mocked)', () => {
  beforeEach(() => tokenStorage.set('t'))

  it('shows the rows the API returns, with the token attached', async () => {
    const fetchMock = mockFetch({
      'GET /applications': page([
        makeApplication({ id: 1, position: 'Backend Engineer' }),
        makeApplication({ id: 2, position: 'Data Engineer' }),
      ]),
      'GET /companies': { body: [] },
    })
    renderPage()

    const table = await screen.findByRole('table', { name: 'Applications' })
    expect(within(table).getByText('Backend Engineer')).toBeInTheDocument()
    expect(within(table).getByText('Data Engineer')).toBeInTheDocument()
    expect(screen.getByText('2 applications, newest first.')).toBeInTheDocument()
    const [, init] = fetchMock.mock.calls[0]!
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer t')
  })

  it('puts status filters and the page in the URL and in the request', async () => {
    const fetchMock = mockFetch({
      'GET /applications': page([makeApplication()], 60),
      'GET /companies': { body: [] },
    })
    renderPage()
    await screen.findByRole('table', { name: 'Applications' })

    fireEvent.click(screen.getByRole('button', { name: /^OA/ }))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('?status=OA'))
    fireEvent.click(screen.getByRole('button', { name: /Next/ }))
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('?status=OA&page=2'),
    )

    const urls = fetchMock.mock.calls.map(([url]) => new URL(String(url)))
    const last = urls.filter((url) => url.pathname === '/applications').at(-1)!
    expect(last.searchParams.getAll('status')).toEqual(['OA'])
    expect(last.searchParams.get('page')).toBe('2')
  })

  it('shows the empty state when there are no applications at all', async () => {
    mockFetch({ 'GET /applications': page([], 0), 'GET /companies': { body: [] } })
    renderPage()
    expect(await screen.findByText('No applications yet')).toBeInTheDocument()
  })

  it('keeps the filters on screen when nothing matches them', async () => {
    mockFetch({ 'GET /applications': page([], 0), 'GET /companies': { body: [] } })
    renderPage('/applications?status=OFFER')
    expect(await screen.findByText('Nothing matches these filters')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent(/^\/applications$/),
    )
  })

  it('shows the error panel with a retry when the API fails', async () => {
    mockFetch({ 'GET /applications': { status: 500 }, 'GET /companies': { body: [] } })
    renderPage()
    expect(await screen.findByText('We couldn’t load your applications')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('ignores invalid filters in the URL instead of sending them', async () => {
    const fetchMock = mockFetch({ 'GET /applications': page(), 'GET /companies': { body: [] } })
    renderPage('/applications?status=NOPE&company=abc&page=-3')
    await screen.findByRole('table', { name: 'Applications' })
    const url = new URL(
      String(fetchMock.mock.calls.find(([u]) => String(u).includes('/applications'))![0]),
    )
    expect(url.searchParams.has('status')).toBe(false)
    expect(url.searchParams.has('company_id')).toBe(false)
    expect(url.searchParams.get('page')).toBe('1')
  })

  it('moves a page past the end back to the last page', async () => {
    mockFetch({
      'GET /applications': page([makeApplication()], 30),
      'GET /companies': { body: [] },
    })
    renderPage('/applications?page=9')
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('?page=2'))
  })

  it('keeps the filters on screen when a filtered load fails', async () => {
    mockFetch({ 'GET /applications': { status: 500 }, 'GET /companies': { body: [] } })
    renderPage('/applications?status=OA')
    expect(await screen.findByText(/These applications didn’t load/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^OA/ })).toBeInTheDocument()
  })

  it('narrows to what needs you, with the count on the filter', async () => {
    const fetchMock = mockFetch({
      'GET /applications': page([makeApplication({ next_action: 'FINISH_APPLICATION' })], 3),
      'GET /companies': { body: [] },
    })
    renderPage('/applications?status=APPLIED')
    const table = await screen.findByRole('table', { name: 'Applications' })
    // Twice: in its column, and under the position for phones (CSS shows one of them).
    expect(within(table).getAllByText('Finish application')).toHaveLength(2)

    const filter = await screen.findByRole('button', { name: 'Needs you 3' })
    expect(filter).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(filter)
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('?status=APPLIED&needs_you=1'),
    )
    expect(filter).toHaveAttribute('aria-pressed', 'true')
    const last = new URL(String(fetchMock.mock.calls.at(-1)![0]))
    expect(last.searchParams.get('needs_you')).toBe('true')
    expect(last.searchParams.getAll('status')).toEqual(['APPLIED'])
  })

  it('says where to finish an application, until you say it is done', async () => {
    let app = makeApplication({ id: 1, status: 'APPLIED', next_action: 'FINISH_APPLICATION' })
    const sent: unknown[] = []
    mockFetch({
      'GET /applications/1': () => ({ body: app }),
      'GET /applications/1/events': { body: [] },
      'GET /applications/1/links': {
        body: [{ kind: 'APPLICATION', url: 'https://apply.nimbus.example/profile' }],
      },
      'GET /resumes': { body: [] },
      'PATCH /applications/1': (body) => {
        sent.push(body)
        app = { ...app, ...(body as object) }
        return { body: app }
      },
    })
    renderPage('/applications/1')
    const notice = await screen.findByRole('region', { name: 'Application not finished' })
    expect(await within(notice).findByRole('link', { name: /Finish application/ })).toHaveAttribute(
      'href',
      'https://apply.nimbus.example/profile',
    )
    fireEvent.click(within(notice).getByRole('button', { name: 'I finished it' }))
    await waitFor(() => expect(notice).not.toBeInTheDocument())

    // And back, by hand, for one no email told JobBear about.
    fireEvent.click(screen.getByRole('button', { name: 'I still have to finish it' }))
    expect(
      await screen.findByRole('region', { name: 'Application not finished' }),
    ).toBeInTheDocument()
    expect(sent).toEqual([{ next_action: 'WAITING' }, { next_action: 'FINISH_APPLICATION' }])
  })

  it.each([
    ['OA', 'PREPARE_OA', 'I did the test', 'I still have a test to do'],
    ['INTERVIEWING', 'PREPARE_INTERVIEW', 'I did the interview', 'I still have an interview'],
  ] as const)('marks a step of %s as done, and back', async (status, step, done, undo) => {
    let app = makeApplication({ id: 1, status, next_action: step })
    const sent: unknown[] = []
    mockFetch({
      'GET /applications/1': () => ({ body: app }),
      'GET /applications/1/events': { body: [] },
      'GET /applications/1/links': { body: [] },
      'GET /resumes': { body: [] },
      'PATCH /applications/1': (body) => {
        sent.push(body)
        app = { ...app, ...(body as object) }
        return { body: app }
      },
    })
    renderPage('/applications/1')
    fireEvent.click(await screen.findByRole('button', { name: done }))
    fireEvent.click(await screen.findByRole('button', { name: undo }))
    expect(await screen.findByRole('button', { name: done })).toBeInTheDocument()
    expect(sent).toEqual([{ next_action: 'WAITING' }, { next_action: step }])
  })

  it('says an application is not there when the API answers 404', async () => {
    mockFetch({ 'GET /applications/99': { status: 404, body: { detail: 'not found' } } })
    renderPage('/applications/99')
    expect(await screen.findByText('This application isn’t here')).toBeInTheDocument()
  })
})

describe('Applications (demo build)', () => {
  it('shows not found for an unknown id instead of crashing', async () => {
    vi.stubEnv('VITE_DEMO', 'true')
    renderPage('/applications/999')
    expect(await screen.findByText('This application isn’t here')).toBeInTheDocument()
  })

  it('shows the sample applications without calling any API', async () => {
    vi.stubEnv('VITE_DEMO', 'true')
    const fetchMock = mockFetch({})
    renderPage()
    expect(await screen.findByText('Backend Engineer Intern')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
