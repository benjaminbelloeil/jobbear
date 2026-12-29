import { fireEvent, screen, waitFor } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'

import { tokenStorage } from '../api/client'
import { makeApplication, makeResume } from '../test/fixtures'
import { LocationProbe, mockFetch, renderWithProviders } from '../test/utils'
import NewApplication from './NewApplication'

const companies = {
  body: [{ id: 3, name: 'Acme Corp', domain: null, website: null, location: null, created_at: '' }],
}

function renderForm() {
  return renderWithProviders(
    <>
      <Routes>
        <Route path="/applications/new" element={<NewApplication />} />
        <Route path="/applications/:id" element={<h1>Detail page</h1>} />
      </Routes>
      <LocationProbe />
    </>,
    { route: '/applications/new' },
  )
}

async function chooseCompany() {
  fireEvent.click(await screen.findByRole('combobox', { name: /Company/ }))
  fireEvent.click(await screen.findByRole('option', { name: 'Acme Corp' }))
}

const save = () => fireEvent.click(screen.getByRole('button', { name: /Save application/ }))

describe('New application', () => {
  beforeEach(() => tokenStorage.set('t'))

  it('checks the form before sending anything', async () => {
    const fetchMock = mockFetch({ 'GET /companies': companies })
    renderForm()
    save()
    expect(await screen.findByText('Enter the position you applied for.')).toBeInTheDocument()
    expect(screen.getByText('Choose the company, or add it.')).toBeInTheDocument()
    expect(screen.getByLabelText('Position')).toHaveAttribute('aria-invalid', 'true')
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
  })

  it('posts the cleaned-up body and opens the new application', async () => {
    let body: unknown
    mockFetch({
      'GET /companies': companies,
      'POST /applications': (sent) => {
        body = sent
        return { status: 201, body: makeApplication({ id: 42 }) }
      },
    })
    renderForm()
    await chooseCompany()
    fireEvent.change(screen.getByLabelText('Position'), { target: { value: '  Data Engineer ' } })
    save()

    await screen.findByRole('heading', { name: 'Detail page' })
    expect(screen.getByTestId('location')).toHaveTextContent('/applications/42')
    expect(body).toMatchObject({
      company_id: 3,
      position: 'Data Engineer',
      source: 'ATS',
      job_url: null,
      remote: false,
    })
  })

  it('puts a 422 field error from the server next to its field', async () => {
    mockFetch({
      'GET /companies': companies,
      'POST /applications': {
        status: 422,
        body: { detail: [{ loc: ['body', 'location'], msg: 'Location is not valid' }] },
      },
    })
    renderForm()
    await chooseCompany()
    fireEvent.change(screen.getByLabelText('Position'), { target: { value: 'Data Engineer' } })
    save()
    expect(await screen.findByText('Location is not valid')).toBeInTheDocument()
    expect(screen.getByLabelText(/Location/)).toHaveAccessibleDescription('Location is not valid')
  })

  it('still says something when a 422 names a field the form does not show', async () => {
    mockFetch({
      'GET /companies': companies,
      'POST /applications': {
        status: 422,
        body: { detail: [{ loc: ['body', 'next_action'], msg: 'Input should be valid' }] },
      },
    })
    renderForm()
    await chooseCompany()
    fireEvent.change(screen.getByLabelText('Position'), { target: { value: 'Data Engineer' } })
    save()
    await waitFor(() =>
      expect(
        screen.getAllByRole('alert').some((el) => el.textContent === 'Some fields need fixing.'),
      ).toBe(true),
    )
  })

  it('says when a new company already exists (409)', async () => {
    mockFetch({
      'GET /companies': companies,
      'POST /companies': {
        status: 409,
        body: { detail: "Company with name 'Acme Corp' already exists." },
      },
    })
    renderForm()
    fireEvent.click(await screen.findByRole('button', { name: 'Add a company' }))
    fireEvent.change(screen.getByLabelText('New company'), { target: { value: 'acme corp' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(
      await screen.findByText('That company is already in the list. Pick it above.'),
    ).toBeInTheDocument()
  })

  it('sends one request when Save is clicked twice', async () => {
    let posts = 0
    let answer: (r: Response) => void = () => {}
    vi.stubGlobal(
      'fetch',
      vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === 'POST') {
          posts += 1
          return new Promise<Response>((resolve) => {
            answer = resolve
          })
        }
        return Promise.resolve(new Response(JSON.stringify(companies.body)))
      }),
    )
    renderForm()
    await chooseCompany()
    fireEvent.change(screen.getByLabelText('Position'), { target: { value: 'Data Engineer' } })
    save()
    const saving = await screen.findByRole('button', { name: /Saving…/ })
    fireEvent.click(saving)
    fireEvent.submit(saving.closest('form')!)
    expect(posts).toBe(1)
    answer(new Response(JSON.stringify(makeApplication({ id: 7 })), { status: 201 }))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/applications/7'))
  })

  it('adds a company inline and selects it', async () => {
    mockFetch({
      'GET /companies': companies,
      'POST /companies': {
        status: 201,
        body: {
          id: 9,
          name: 'Globex',
          domain: null,
          website: null,
          location: null,
          created_at: '',
        },
      },
    })
    renderForm()
    fireEvent.click(await screen.findByRole('button', { name: 'Add a company' }))
    fireEvent.change(screen.getByLabelText('New company'), { target: { value: 'Globex' } })
    fireEvent.keyDown(screen.getByLabelText('New company'), { key: 'Enter' })
    await waitFor(() => expect(screen.queryByLabelText('New company')).not.toBeInTheDocument())
  })

  it('saves the job description and a resume uploaded from the form', async () => {
    let body: unknown
    let uploaded = false
    mockFetch({
      'GET /companies': companies,
      'GET /resumes': () => ({ body: uploaded ? [makeResume({ id: 9 })] : [] }),
      'POST /resumes': () => {
        uploaded = true
        return { status: 201, body: makeResume({ id: 9 }) }
      },
      'POST /applications': (sent) => {
        body = sent
        return { status: 201, body: makeApplication({ id: 42 }) }
      },
    })
    renderForm()
    await chooseCompany()
    fireEvent.change(screen.getByLabelText('Position'), { target: { value: 'Dev' } })
    fireEvent.change(screen.getByLabelText(/Job description/), {
      target: { value: ' Build APIs ' },
    })
    fireEvent.change(screen.getByLabelText(/Upload a PDF/), {
      target: { files: [new File(['%PDF-'], 'backend.pdf', { type: 'application/pdf' })] },
    })
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: /Resume sent/ })).toHaveTextContent('Backend'),
    )
    save()
    await screen.findByRole('heading', { name: 'Detail page' })
    expect(body).toMatchObject({ posting_text: 'Build APIs', resume_id: 9 })
  })

  // --- Filling in from a posting link ---

  const LINK = 'https://job-boards.greenhouse.io/nimbus/jobs/4412'
  const posting = {
    site: 'Greenhouse',
    company: 'Nimbus Labs',
    company_id: null as number | null,
    position: 'Platform Engineer',
    location: 'Zurich',
    remote: true,
    posting_text: 'Run the platform.',
  }
  const pasteLink = (link: string) => {
    const input = screen.getByLabelText(/Job posting link/)
    fireEvent.paste(input)
    fireEvent.change(input, { target: { value: link } })
  }

  it('fills the empty fields from a pasted link and creates the company on save', async () => {
    let body: unknown
    let company: unknown
    mockFetch({
      'GET /companies': companies,
      'GET /resumes': { body: [makeResume({ id: 9, is_default: true })] },
      'POST /postings/lookup': { body: posting },
      'POST /companies': (sent) => {
        company = sent
        return { status: 201, body: { ...companies.body[0], id: 12, name: 'Nimbus Labs' } }
      },
      'POST /applications': (sent) => {
        body = sent
        return { status: 201, body: makeApplication({ id: 42 }) }
      },
    })
    renderForm()
    fireEvent.change(screen.getByLabelText(/Location/), { target: { value: 'Basel' } })
    pasteLink(LINK)
    expect(await screen.findByText(/Filled in the empty fields from Greenhouse/)).toBeVisible()
    expect(screen.getByLabelText(/Job description/)).toHaveValue('Run the platform.')
    expect(company).toBeUndefined()
    save()

    await screen.findByRole('heading', { name: 'Detail page' })
    expect(company).toEqual({ name: 'Nimbus Labs' })
    expect(body).toMatchObject({
      company_id: 12,
      position: 'Platform Engineer',
      location: 'Basel', // typed by the user: never replaced
      remote: true,
      job_url: LINK,
      resume_id: 9, // the default, without picking it
    })
  })

  it('replaces what the last link filled in when another link is pasted', async () => {
    let reply = posting
    mockFetch({ 'GET /companies': companies, 'POST /postings/lookup': () => ({ body: reply }) })
    renderForm()
    pasteLink(LINK)
    await waitFor(() => expect(screen.getByLabelText('Position')).toHaveValue('Platform Engineer'))
    reply = { ...posting, position: 'Data Engineer', company_id: 3 }
    pasteLink(`${LINK}3`)
    await waitFor(() => expect(screen.getByLabelText('Position')).toHaveValue('Data Engineer'))
    expect(screen.getByRole('combobox', { name: /Company/ })).toHaveValue('Acme Corp')
  })

  it('says why a link gave nothing, and asks no server about other sites', async () => {
    const fetchMock = mockFetch({
      'GET /companies': companies,
      'POST /postings/lookup': { status: 404, body: { detail: 'Greenhouse no longer has it.' } },
    })
    renderForm()
    pasteLink('https://www.linkedin.com/jobs/view/1')
    expect(screen.queryByRole('button', { name: 'Fill in from link' })).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
    pasteLink(LINK)
    expect(await screen.findByText('Greenhouse no longer has it.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  describe('opened by the browser extension', () => {
    const clip = (job: object) => sessionStorage.setItem('jobbear.clipped-job', JSON.stringify(job))

    it('is filled in, and uses the company you already have', async () => {
      let body: unknown
      mockFetch({
        'GET /companies': companies,
        'POST /applications': (sent) => {
          body = sent
          return { status: 201, body: makeApplication({ id: 42 }) }
        },
      })
      clip({
        url: 'https://www.linkedin.com/jobs/view/42/',
        position: 'Data Engineer',
        company: 'ACME Corp.',
        description: 'Build APIs',
      })
      renderForm()
      expect(await screen.findByDisplayValue('Acme Corp')).toBeInTheDocument()
      expect(screen.getByText(/Filled in from the page you were on/)).toBeInTheDocument()
      save()
      await screen.findByRole('heading', { name: 'Detail page' })
      expect(body).toMatchObject({
        company_id: 3,
        position: 'Data Engineer',
        job_url: 'https://www.linkedin.com/jobs/view/42/',
        source: 'LINKEDIN',
        posting_text: 'Build APIs',
      })
      expect(sessionStorage.getItem('jobbear.clipped-job')).toBeNull()
    })

    it('reads the link when the page gave no description', async () => {
      mockFetch({
        'GET /companies': companies,
        'POST /postings/lookup': {
          body: {
            site: 'Greenhouse',
            company: 'Northwind',
            company_id: null,
            position: 'Data Engineer',
            location: 'Zürich',
            remote: false,
            posting_text: 'Build pipelines',
          },
        },
      })
      clip({ url: 'https://job-boards.greenhouse.io/northwind/jobs/1', position: 'Job details' })
      renderForm()
      await waitFor(() => expect(screen.getByLabelText('Position')).toHaveValue('Data Engineer'))
      expect(screen.getByLabelText(/Job description/)).toHaveValue('Build pipelines')
      expect(screen.getByDisplayValue('Northwind')).toBeInTheDocument()
    })
  })
})
