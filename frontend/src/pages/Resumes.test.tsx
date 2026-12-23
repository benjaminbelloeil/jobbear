import { fireEvent, screen, waitFor, within } from '@testing-library/react'

import { tokenStorage } from '../api/client'
import { makeApplication, makeResume } from '../test/fixtures'
import { mockFetch, renderWithProviders } from '../test/utils'
import Resumes from './Resumes'

const pdf = (name = 'backend.pdf') => new File(['%PDF-1.7'], name, { type: 'application/pdf' })
const pick = (label: RegExp, file: File) =>
  fireEvent.change(screen.getByLabelText(label), { target: { files: [file] } })
const noApps = { body: { items: [], total: 0, page: 1, page_size: 100 } }

describe('Resumes', () => {
  beforeEach(() => tokenStorage.set('t'))
  afterEach(() => vi.unstubAllEnvs())

  it('uploads the first version from the empty page', async () => {
    let sent: FormData | undefined
    mockFetch({
      'GET /resumes': () => ({ body: sent ? [makeResume({ name: 'backend' })] : [] }),
      'GET /applications': noApps,
      'POST /resumes': (body) => {
        sent = body as FormData
        return { status: 201, body: makeResume({ name: 'backend' }) }
      },
    })
    renderWithProviders(<Resumes />, { route: '/resumes' })
    await screen.findByText('No resume versions yet')
    pick(/Upload a resume/, pdf())

    expect(await screen.findByRole('heading', { name: 'backend' })).toBeInTheDocument()
    expect((sent?.get('file') as File).name).toBe('backend.pdf')
    // Never sent: no made-up 0% reply rate.
    expect(screen.getByText('Not sent yet')).toBeInTheDocument()
  })

  it('refuses a file that is not a PDF before sending it', async () => {
    const fetchMock = mockFetch({ 'GET /resumes': { body: [] } })
    renderWithProviders(<Resumes />, { route: '/resumes' })
    await screen.findByText('No resume versions yet')
    pick(/Upload a resume/, new File(['x'], 'cv.docx'))
    expect(await screen.findByText(/That isn’t a PDF/)).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
  })

  it('lists the jobs a version was sent to, and asks before deleting it', async () => {
    let deleted = false
    mockFetch({
      'GET /resumes': () => ({
        body: deleted ? [] : [makeResume({ name: 'Backend', applications: 1 })],
      }),
      'GET /applications': {
        body: { items: [makeApplication({ resume_id: 1 })], total: 1, page: 1, page_size: 100 },
      },
      'DELETE /resumes/1': () => {
        deleted = true
        return { status: 204 }
      },
    })
    renderWithProviders(<Resumes />, { route: '/resumes' })
    const list = await screen.findByRole('list', { name: 'Applications sent with Backend' })
    expect(within(list).getByText('Backend Engineer')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete version' }))
    expect(screen.getByText(/application you sent with it will show no resume/)).toBeInTheDocument()
    expect(deleted).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Delete version' }))
    await waitFor(() => expect(screen.getByText('No resume versions yet')).toBeInTheDocument())
  })

  it('shows the sample versions in the demo', () => {
    vi.stubEnv('VITE_DEMO', 'true')
    renderWithProviders(<Resumes />, { route: '/resumes' })
    expect(screen.getAllByText('Backend v3').length).toBeGreaterThan(0)
  })
})
