import { fireEvent, screen, waitFor } from '@testing-library/react'

import { tokenStorage } from '../../api/client'
import { makeApplication } from '../../test/fixtures'
import { mockFetch, renderWithProviders } from '../../test/utils'
import PostingPanel from './PostingPanel'

describe('PostingPanel', () => {
  beforeEach(() => tokenStorage.set('t'))

  it('takes a posting pasted after the application was logged', async () => {
    let sent: unknown
    mockFetch({
      'PATCH /applications/1': (body) => {
        sent = body
        return { body: makeApplication({ posting_text: 'Build APIs' }) }
      },
    })
    renderWithProviders(<PostingPanel app={makeApplication()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Paste the job page' }))
    fireEvent.change(await screen.findByLabelText('Job description'), {
      target: { value: ' Build APIs ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save posting' }))
    await screen.findByRole('button', { name: 'Paste the job page' })
    expect(sent).toEqual({ posting_text: 'Build APIs' })
  })

  it('says so when the text is too long, instead of cutting it', () => {
    const fetchMock = mockFetch({})
    renderWithProviders(<PostingPanel app={makeApplication({ posting_text: 'Old' })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit posting' }))
    fireEvent.change(screen.getByLabelText('Job description'), {
      target: { value: 'x'.repeat(30_001) },
    })
    expect(screen.getByRole('alert')).toHaveTextContent('Keep it under')
    fireEvent.click(screen.getByRole('button', { name: 'Save posting' }))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  const PAGE =
    'Home\nBackend Engineer\nAcme Corp • Zurich\nAbout the job\nBuild APIs\n… more\nSimilar jobs'
  const copied = (readText: () => Promise<string>) =>
    vi.stubGlobal('navigator', { ...navigator, clipboard: { readText } })
  const LINKEDIN = { job_url: 'https://www.linkedin.com/jobs/view/1', position: 'Backend Engineer' }

  afterEach(() => vi.unstubAllGlobals())

  it('saves only the description of a copied LinkedIn page, in one click', async () => {
    let sent: unknown
    mockFetch({
      'PATCH /applications/1': (body) => {
        sent = body
        return { body: makeApplication({ posting_text: 'Build APIs' }) }
      },
    })
    copied(() => Promise.resolve(PAGE))
    renderWithProviders(<PostingPanel app={makeApplication(LINKEDIN)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Paste the job page' }))
    await waitFor(() => expect(sent).toEqual({ posting_text: 'Build APIs' }))
  })

  it('shows a page about another job instead of saving it', async () => {
    const fetchMock = mockFetch({})
    copied(() => Promise.resolve(PAGE))
    renderWithProviders(
      <PostingPanel app={makeApplication({ ...LINKEDIN, position: 'Data Analyst' })} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Paste the job page' }))
    expect(await screen.findByLabelText('Job description')).toHaveValue('Build APIs')
    expect(screen.getByText(/may be about another job/)).toBeVisible()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('never saves other copied text by itself', async () => {
    const fetchMock = mockFetch({})
    copied(() => Promise.resolve('my notes'))
    renderWithProviders(<PostingPanel app={makeApplication(LINKEDIN)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Paste the job page' }))
    expect(await screen.findByLabelText('Job description')).toHaveValue('my notes')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('opens an empty box when the browser refuses, and cleans what is pasted there', async () => {
    let sent: unknown
    mockFetch({
      'PATCH /applications/1': (body) => {
        sent = body
        return { body: makeApplication({ posting_text: 'Build APIs' }) }
      },
    })
    copied(() => Promise.reject(new Error('denied')))
    renderWithProviders(<PostingPanel app={makeApplication(LINKEDIN)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Paste the job page' }))
    const box = await screen.findByLabelText('Job description')
    expect(box).toHaveValue('')
    fireEvent.paste(box, { clipboardData: { getData: () => PAGE } })
    await waitFor(() => expect(sent).toEqual({ posting_text: 'Build APIs' }))
  })

  it('looks on the company’s site, and says so when it isn’t there', async () => {
    mockFetch({
      'POST /applications/1/posting/find': { status: 404, body: { detail: 'Not found there.' } },
    })
    renderWithProviders(<PostingPanel app={makeApplication(LINKEDIN)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Look on the company’s site' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Not found there.')
  })

  it('links to where the description was found', () => {
    const url = 'https://apply.workable.com/acme/j/A1/'
    renderWithProviders(
      <PostingPanel app={makeApplication({ posting_text: 'Hi', posting_source_url: url })} />,
    )
    expect(screen.getByRole('link', { name: 'Check it’s your job' })).toHaveAttribute('href', url)
  })

  it('lays out a saved posting, and folds a long one', () => {
    const text = `Requirements\n- Python\n- SQL\n\n${'We build things. '.repeat(100)}`
    renderWithProviders(<PostingPanel app={makeApplication({ posting_text: text })} />)
    expect(screen.getByRole('heading', { name: 'Requirements' })).toBeInTheDocument()
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Python',
      'SQL',
    ])
    const more = screen.getByRole('button', { name: 'Show the whole description' })
    expect(more).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(more)
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
  })
})
