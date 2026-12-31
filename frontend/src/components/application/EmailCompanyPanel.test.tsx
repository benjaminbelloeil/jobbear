import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { api, ApiError } from '../../api/client'
import { queryKeys } from '../../api/queryKeys'
import { MAILBOX_KEY } from '../../lib/mailboxChoice'
import { makeApplication } from '../../test/fixtures'
import type { Application, OutgoingEmail } from '../../types'
import EmailCompanyPanel from './EmailCompanyPanel'

const COMPANY = {
  id: 1,
  name: 'R&D Labs',
  domain: null,
  website: null,
  location: null,
  created_at: '2026-12-01T09:00:00Z',
}

function show(
  address: string | null,
  app: Partial<Application> = {},
  hash = '#write',
  resumes: unknown[] = [],
  contact: object = {},
) {
  vi.spyOn(api, 'get').mockImplementation((path) =>
    Promise.resolve(
      path === '/account'
        ? { email: 'sam@example.com', name: 'Sam Lee', created_at: '2026-12-01T09:00:00Z' }
        : path === '/resumes'
          ? resumes
          : {
              address,
              source: address ? 'EMAIL' : null,
              page: null,
              ...contact,
            },
    ),
  )
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[`/applications/1${hash}`]}>
        <EmailCompanyPanel
          app={makeApplication({ id: 1, position: 'API Engineer', company: COMPANY, ...app })}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
// Most of these are about what follows once a mailbox is chosen.
beforeEach(() => localStorage.setItem(MAILBOX_KEY, 'gmail'))
afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
})

const switchTo = (mailbox: RegExp) => fireEvent.click(screen.getByRole('radio', { name: mailbox }))
const href = (name: RegExp) => screen.getByRole('link', { name }).getAttribute('href')!

it('opens a ready follow-up in Gmail, Outlook or the mail app', async () => {
  show('ana@rd.example')
  await waitFor(() => expect(screen.getByLabelText('To')).toHaveValue('ana@rd.example'))
  await waitFor(() =>
    expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toMatch(/Sam Lee$/),
  )
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Q&A?\n50% + more' } })

  const gmail = new URL(href(/Gmail/))
  expect(gmail.origin).toBe('https://mail.google.com')
  expect(gmail.searchParams.get('to')).toBe('ana@rd.example')
  expect(gmail.searchParams.get('su')).toBe('Following up: API Engineer application')
  expect(gmail.searchParams.get('body')).toBe('Q&A?\n50% + more')

  // What you wrote stays when you change your mind about the mailbox.
  switchTo(/Outlook/)
  const outlook = new URL(href(/Outlook/))
  expect(outlook.searchParams.get('to')).toBe('ana@rd.example')
  expect(outlook.searchParams.get('body')).toBe('Q&A?\n50% + more')

  switchTo(/Other/)
  expect(href(/mail app/)).toBe(
    'mailto:ana@rd.example?subject=Following%20up%3A%20API%20Engineer%20application&body=Q%26A%3F%0D%0A50%25%20%2B%20more',
  )
})

it('lets you type the address when no email has one', () => {
  show(null)
  // Typed text stays an address: it can't add a copy to someone else.
  fireEvent.change(screen.getByLabelText('To'), { target: { value: 'a@b.example?cc=x@y.example' } })
  switchTo(/Other/)
  expect(href(/mail app/)).toMatch(/^mailto:a@b\.example%3Fcc%3Dx@y\.example\?subject=/)
})

it('does not call it a follow-up once you are interviewing', async () => {
  show('ana@rd.example', { status: 'INTERVIEWING', next_action: 'PREPARE_INTERVIEW' })
  expect(await screen.findByLabelText('Subject')).toHaveValue('API Engineer application')
})

it('records a follow-up only when you say you sent it', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue(makeApplication())
  // The usual case: nothing on your list, only the calendar's reminder.
  show('ana@rd.example', { next_action: 'WAITING' })
  expect(screen.queryByRole('button', { name: 'I sent it' })).toBeNull()
  fireEvent.click(await screen.findByRole('link', { name: /Gmail/ }))
  expect(post).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'I sent it' }))
  await waitFor(() => expect(post).toHaveBeenCalledWith('/applications/1/followed-up'))
  await waitFor(() => expect(screen.queryByLabelText('Message')).toBeNull())
})

it('also asks after you copy the message to paste it yourself', async () => {
  show('ana@rd.example', { next_action: 'WAITING' })
  fireEvent.click(await screen.findByRole('button', { name: 'Copy message' }))
  expect(await screen.findByRole('button', { name: 'I sent it' })).toBeInTheDocument()
})

const RESUMES = [
  { id: 1, name: 'General', file_name: 'general.pdf', is_default: true },
  { id: 2, name: 'Backend', file_name: 'backend.pdf', is_default: false },
]

it('downloads the resume you sent there, to attach it', async () => {
  const blob = vi.spyOn(api, 'blob').mockResolvedValue(new Blob(['%PDF-']))
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
  show('ana@rd.example', { resume_id: 2 }, '#write', RESUMES)
  expect(await screen.findByText(/backend\.pdf downloads/)).toBeInTheDocument()
  expect(new URL(href(/Gmail/)).searchParams.get('body')).toMatch(/My resume is attached\./)
  expect(blob).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('link', { name: /Gmail/ }))
  await waitFor(() => expect(blob).toHaveBeenCalledExactlyOnceWith('/resumes/2/file'))
})

it('sends no resume when you say so', async () => {
  const blob = vi.spyOn(api, 'blob')
  show('ana@rd.example', {}, '#write', RESUMES)
  await screen.findByText(/general\.pdf downloads/)
  fireEvent.click(screen.getByRole('combobox', { name: /Resume/ }))
  fireEvent.click(screen.getByRole('option', { name: 'No resume' }))
  expect(new URL(href(/Gmail/)).searchParams.get('body')).not.toMatch(/attached/)
  fireEvent.click(screen.getByRole('link', { name: /Gmail/ }))
  expect(blob).not.toHaveBeenCalled()
})

it('keeps your edits but not a promise of a resume you turned off', async () => {
  show('ana@rd.example', {}, '#write', RESUMES)
  await screen.findByText(/general\.pdf downloads/)
  const message = screen.getByLabelText('Message') as HTMLTextAreaElement
  fireEvent.change(message, { target: { value: message.value.replace('Hello,', 'Hi Ana,') } })
  const choose = (name: string) => {
    fireEvent.click(screen.getByRole('combobox', { name: /Resume/ }))
    fireEvent.click(screen.getByRole('option', { name: new RegExp(name) }))
  }
  choose('No resume')
  expect(message.value).toMatch(/^Hi Ana,/)
  expect(message.value).not.toMatch(/attached/)
  choose('Backend')
  expect(message.value).toMatch(/^Hi Ana,[^]*My resume is attached\.\n\nThank you,/)
})

it('mentions the resume in a message you edited before the list loaded', async () => {
  show('ana@rd.example', {}, '#write', RESUMES)
  const message = screen.getByLabelText('Message') as HTMLTextAreaElement
  fireEvent.change(message, { target: { value: 'Hi Ana,\n\nAny news?\n\nThank you,\nSam' } })
  await screen.findByText(/general\.pdf downloads/)
  expect(message.value).toBe('Hi Ana,\n\nAny news? My resume is attached.\n\nThank you,\nSam')
})

it('says that your resumes are still loading', async () => {
  show('ana@rd.example', {}, '#write', RESUMES)
  expect(screen.getByText(/Loading your resumes/)).toBeInTheDocument()
  await screen.findByText(/general\.pdf downloads/)
  expect(screen.queryByText(/Loading your resumes/)).toBeNull()
})

it('says so when your resumes don’t load, and lets you try again', async () => {
  show('ana@rd.example', {}, '#write', RESUMES)
  cleanup()
  const get = vi.mocked(api.get)
  const answer = get.getMockImplementation()!
  let broken = true
  get.mockImplementation((path, options) =>
    path === '/resumes' && broken ? Promise.reject(new Error('offline')) : answer(path, options),
  )
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/applications/1#write']}>
        <EmailCompanyPanel app={makeApplication({ id: 1, company: COMPANY })} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  expect(await screen.findByText(/Couldn’t load your resumes/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /Gmail/ })).toBeInTheDocument()
  broken = false
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText(/general\.pdf downloads/)).toBeInTheDocument()
})

it('stays closed until you want to write', () => {
  show('ana@rd.example', {}, '')
  expect(screen.getByRole('link', { name: 'All follow-ups' })).toHaveAttribute(
    'href',
    '/follow-ups',
  )
  expect(screen.queryByLabelText('Message')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Write email' }))
  expect(screen.getByLabelText('Message')).toBeInTheDocument()
})

it('says when the typed address can’t receive email, and sends nothing there', async () => {
  const patch = vi
    .spyOn(api, 'patch')
    .mockRejectedValue(new ApiError(422, 'rd.exmaple doesn’t take email. Check the address.'))
  const post = vi.spyOn(api, 'post')
  await visit()
  const to = screen.getByLabelText('To')
  fireEvent.change(to, { target: { value: 'ana@rd.exmaple' } })
  fireEvent.blur(to)
  expect(await screen.findByText(/rd\.exmaple doesn’t take email/)).toBeVisible()
  expect(screen.queryByText(/didn’t keep this address/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  expect(screen.queryByRole('button', { name: 'Yes, send it' })).toBeNull()
  // Fixed: the error was about the other one.
  fireEvent.change(to, { target: { value: 'ana@rd.example' } })
  expect(screen.queryByText(/doesn’t take email/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  expect(screen.getByRole('button', { name: 'Yes, send it' })).toBeVisible()
  expect(patch).toHaveBeenCalledOnce()
  expect(post).not.toHaveBeenCalled()
})

it('keeps the address you typed once you open your mailbox', async () => {
  const patch = vi.spyOn(api, 'patch').mockResolvedValue({
    address: 'ana@rd.example',
    source: 'SAVED',
    page: null,
  })
  show(null)
  fireEvent.change(screen.getByLabelText('To'), { target: { value: 'not an address' } })
  fireEvent.click(screen.getByRole('link', { name: /Gmail/ }))
  expect(patch).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('To'), { target: { value: 'ana@rd.example' } })
  fireEvent.click(screen.getByRole('link', { name: /Gmail/ }))
  await waitFor(() =>
    expect(patch).toHaveBeenCalledWith('/applications/1/contact', { address: 'ana@rd.example' }),
  )
})

it('sends it from your Gmail after you confirm', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({ state: 'SENT' })
  show('ana@rd.example')
  const get = vi.mocked(api.get).getMockImplementation()!
  vi.mocked(api.get).mockImplementation((path, options) =>
    path === '/mailbox'
      ? Promise.resolve({
          providers: ['gmail'],
          mailboxes: [{ id: 1, provider: 'gmail', email: 'sam@gmail.example' }],
        })
      : get(path, options),
  )
  cleanup()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/applications/1#write']}>
        <EmailCompanyPanel app={makeApplication({ id: 1, position: 'Dev', company: COMPANY })} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await waitFor(() => expect(screen.getByLabelText('To')).toHaveValue('ana@rd.example'))
  fireEvent.click(await screen.findByRole('button', { name: 'Send' }))
  expect(post).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Yes, send it' }))
  expect(await screen.findByText('Sent to ana@rd.example.')).toBeInTheDocument()
  expect(post).toHaveBeenCalledOnce()
  expect(post.mock.calls[0]![1]).toMatchObject({ to: 'ana@rd.example', follow_up: false })
})

it('says where an address is from only while it is that address', async () => {
  show('careers@rd.example', {}, '#write', [], {
    source: 'WEBSITE',
    page: 'https://rd.example/careers',
  })
  expect(await screen.findByText(/From the company’s website/)).toBeVisible()
  fireEvent.change(screen.getByLabelText('To'), { target: { value: 'ana@rd.example' } })
  expect(screen.queryByText(/From the company’s website/)).toBeNull()
  expect(screen.queryByRole('link', { name: /See the page/ })).toBeNull()
  fireEvent.change(screen.getByLabelText('To'), { target: { value: 'careers@rd.example' } })
  expect(screen.getByText(/From the company’s website/)).toBeVisible()
})

it('says so when the typed address isn’t kept, and tries again', async () => {
  const patch = vi.spyOn(api, 'patch').mockRejectedValueOnce(new Error('offline'))
  show(null)
  fireEvent.change(screen.getByLabelText('To'), { target: { value: 'ana@rd.example' } })
  fireEvent.click(screen.getByRole('link', { name: /Gmail/ }))
  expect(await screen.findByText(/didn’t keep this address/)).toBeVisible()
  expect(screen.getByRole('link', { name: /Gmail/ })).toBeVisible()
  patch.mockResolvedValueOnce({
    address: 'ana@rd.example',
    source: 'SAVED',
    page: null,
  })
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(screen.queryByText(/didn’t keep this address/)).toBeNull())
  expect(patch).toHaveBeenCalledTimes(2)
})

it('forgets the address you typed when the company changes, but not your message', async () => {
  show(null)
  cleanup()
  const page = (company_id: number) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/applications/1#write']}>
        <EmailCompanyPanel app={makeApplication({ id: 1, company_id, company: COMPANY })} />
      </MemoryRouter>
    </QueryClientProvider>
  )
  const client = new QueryClient()
  const { rerender } = render(page(1))
  fireEvent.change(screen.getByLabelText('To'), { target: { value: 'ana@old.example' } })
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Hello' } })
  rerender(page(2))
  expect(screen.getByLabelText('To')).toHaveValue('')
  expect(screen.getByLabelText('Message')).toHaveValue('Hello')
})

it('asks again before sending when the company changes', async () => {
  const post = vi.spyOn(api, 'post')
  show('ana@rd.example')
  const get = vi.mocked(api.get).getMockImplementation()!
  vi.mocked(api.get).mockImplementation((path, options) =>
    path === '/mailbox'
      ? Promise.resolve({
          providers: ['gmail'],
          mailboxes: [{ id: 1, provider: 'gmail', email: 'sam@gmail.example' }],
        })
      : get(path, options),
  )
  cleanup()
  const client = new QueryClient()
  const page = (company_id: number) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/applications/1#write']}>
        <EmailCompanyPanel app={makeApplication({ id: 1, company_id, company: COMPANY })} />
      </MemoryRouter>
    </QueryClientProvider>
  )
  const { rerender } = render(page(1))
  await waitFor(() => expect(screen.getByLabelText('To')).toHaveValue('ana@rd.example'))
  fireEvent.click(await screen.findByRole('button', { name: 'Send' }))
  expect(screen.getByRole('button', { name: 'Yes, send it' })).toBeVisible()
  rerender(page(2))
  expect(screen.queryByRole('button', { name: 'Yes, send it' })).toBeNull()
  expect(post).not.toHaveBeenCalled()
})

it('forgets the typed address when the company and the resume change together', async () => {
  show(null, {}, '#write', [])
  cleanup()
  const client = new QueryClient()
  const resume = { id: 3, name: 'Old', file_name: 'old.pdf', is_default: false }
  client.setQueryData(queryKeys.resumes.all, [resume])
  const page = (company_id: number, resume_id: number | null) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/applications/1#write']}>
        <EmailCompanyPanel
          app={makeApplication({ id: 1, company_id, resume_id, company: COMPANY })}
        />
      </MemoryRouter>
    </QueryClientProvider>
  )
  vi.mocked(api.get).mockImplementation((path) =>
    path === '/resumes' ? Promise.resolve([resume]) : new Promise(() => {}),
  )
  const { rerender } = render(page(1, resume.id))
  fireEvent.change(screen.getByLabelText('To'), { target: { value: 'ana@old.example' } })
  fireEvent.change(screen.getByLabelText('Message'), {
    target: { value: 'Hello.\n\nMy resume is attached.' },
  })
  rerender(page(2, null))
  expect(screen.getByLabelText('To')).toHaveValue('')
  expect(screen.getByLabelText('Message')).toHaveValue('Hello.')
})

/** The panel with Gmail connected. */
async function visit(billing: object = { state: 'pass' }) {
  cleanup()
  show('ana@rd.example')
  const get = vi.mocked(api.get).getMockImplementation()!
  vi.mocked(api.get).mockImplementation((path, options) =>
    path === '/mailbox'
      ? Promise.resolve({
          providers: ['gmail'],
          mailboxes: [{ id: 1, provider: 'gmail', email: 'sam@gmail.example' }],
        })
      : path === '/billing'
        ? Promise.resolve(billing)
        : get(path, options),
  )
  cleanup()
  const client = new QueryClient()
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/applications/1#write']}>
        <EmailCompanyPanel app={makeApplication({ id: 1, company: COMPANY })} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await waitFor(() => expect(screen.getByLabelText('To')).toHaveValue('ana@rd.example'))
  return client
}
const confirm = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Send' }))
  fireEvent.click(screen.getByRole('button', { name: 'Yes, send it' }))
}

it('retries under the same key, and says so when only the earlier version went out', async () => {
  const post = vi.spyOn(api, 'post').mockRejectedValueOnce(new TypeError('offline'))
  await visit()
  await confirm()
  expect(await screen.findByText(/JobBear can’t tell if it went out/)).toBeVisible()
  post.mockResolvedValueOnce({ state: 'SENDING' })
  await confirm()
  expect(await screen.findByText(/still on its way out/)).toBeVisible()
  post.mockResolvedValueOnce({ state: 'EARLIER_SENT' })
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Edited' } })
  await confirm()
  expect(await screen.findByText(/earlier version already went out/)).toBeVisible()
  expect(screen.queryByText(/^Sent to/)).toBeNull()
  const keys = post.mock.calls.map((call) => (call[1] as OutgoingEmail).request_key)
  expect(new Set(keys).size).toBe(1)
})

it('asks about an earlier email, and keeps the warning until one goes out', async () => {
  const post = vi
    .spyOn(api, 'post')
    .mockRejectedValueOnce(new ApiError(409, { reason: 'maybe_sent', email_id: 7 }))
  await visit()
  await confirm()
  expect(await screen.findByText(/An earlier email to them may have gone out/)).toBeVisible()

  post.mockRejectedValueOnce(new ApiError(502, 'not_sent'))
  await confirm()
  expect(await screen.findByText(/Gmail didn’t take it/)).toBeVisible()
  expect(screen.getByText(/An earlier email to them may have gone out/)).toBeVisible()

  post.mockResolvedValueOnce({ state: 'SENT' })
  await confirm()
  expect(await screen.findByText('Sent to ana@rd.example.')).toBeVisible()
  const again = post.mock.calls.map((call) => (call[1] as OutgoingEmail).after_email)
  expect(again).toEqual([null, 7, 7])
})

it('warns after Gmail did not answer, also while you confirm another one', async () => {
  vi.spyOn(api, 'post').mockResolvedValueOnce({ state: 'UNKNOWN', email_id: 7 })
  await visit()
  await confirm()
  await screen.findByText(/it may have gone out/)
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  expect(screen.getByRole('button', { name: 'Yes, send it' })).toBeVisible()
  expect(screen.getByText(/it may have gone out/)).toBeVisible()
})

it('names the address it went to, not one typed meanwhile', async () => {
  let answer: (value: unknown) => void = () => {}
  vi.spyOn(api, 'post').mockReturnValue(
    new Promise((resolve) => {
      answer = resolve
    }),
  )
  await visit()
  await confirm()
  fireEvent.change(screen.getByLabelText('To'), { target: { value: 'bo@rd.example' } })
  answer({ state: 'SENT' })
  expect(await screen.findByText('Sent to ana@rd.example.')).toBeVisible()
})

it('without a pass offers one instead of sending, and still opens your own mailbox', async () => {
  await visit({ state: 'free', can_start_trial: false })
  expect(await screen.findByRole('link', { name: 'See passes' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Send' })).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: /Open in Gmail/ })).toBeVisible()
})

it('keeps the warning about an earlier email when the pass ends', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValueOnce({ state: 'UNKNOWN', email_id: 7 })
  const billing = { state: 'pass', can_start_trial: false }
  await visit(billing)
  await confirm()
  expect(await screen.findByText(/may have gone out/)).toBeVisible()
  post.mockImplementationOnce(() => {
    billing.state = 'free'
    return Promise.reject(new ApiError(402, 'Sending from JobBear needs a pass.'))
  })
  await confirm()
  expect(await screen.findByRole('link', { name: 'See passes' })).toBeVisible()
  expect(screen.getByText(/may have gone out/)).toBeVisible()
  expect(screen.getByText('Sending from JobBear needs a pass.')).toBeVisible()
})

it('points to the Sent folder when sending turned off after a lost answer', async () => {
  vi.spyOn(api, 'post').mockRejectedValueOnce(new TypeError('offline'))
  const client = await visit()
  await confirm()
  expect(await screen.findByText(/Send it again to find out/)).toBeVisible()
  act(() => client.setQueryData(queryKeys.billing.all, { state: 'paused' }))
  expect(await screen.findByText(/may have gone out. Look in your Sent folder/)).toBeVisible()
  expect(screen.queryByText(/Send it again/)).not.toBeInTheDocument()
})

it('shows every mailbox, picks none for you, and remembers yours', async () => {
  localStorage.clear()
  show('ana@rd.example')
  const names = () => screen.getAllByRole('radio').map((radio) => radio.parentElement?.textContent)
  expect(names()).toHaveLength(4)
  expect(screen.queryByRole('radio', { checked: true })).toBeNull()
  expect(screen.getByText(/Pick where to send it from/)).toBeVisible()
  expect(screen.queryByRole('link')).toBeNull()
  switchTo(/iCloud/)
  expect(screen.getByRole('link', { name: 'Open in Mail' })).toBeVisible()
  expect(names()).toHaveLength(4)
  cleanup()
  show('ana@rd.example')
  expect(screen.getByRole('radio', { name: /iCloud/ })).toBeChecked()
})

it('starts from the mailbox you connected', async () => {
  localStorage.clear()
  await visit()
  expect(await screen.findByRole('radio', { name: /Gmail, connected/ })).toBeChecked()
  expect(screen.getByRole('button', { name: 'Send' })).toBeVisible()
})

it('never sends from Gmail once you write from another mailbox', async () => {
  const post = vi.spyOn(api, 'post')
  await visit()
  fireEvent.click(await screen.findByRole('button', { name: 'Send' }))
  expect(screen.getByRole('button', { name: 'Yes, send it' })).toBeVisible()
  switchTo(/iCloud/)
  expect(screen.queryByRole('button', { name: 'Yes, send it' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Send' })).toBeNull()
  expect(href(/Open in Mail/)).toMatch(/^mailto:ana@rd\.example/)
  expect(post).not.toHaveBeenCalled()
})

it('offers the Gmail draft when it couldn’t send from here', async () => {
  vi.spyOn(api, 'post').mockRejectedValueOnce(
    new ApiError(429, 'You can send 50 emails a day from here. Try again tomorrow.'),
  )
  await visit()
  await screen.findByRole('button', { name: 'Send' })
  expect(screen.queryByRole('link', { name: /Open in Gmail/ })).toBeNull()
  await confirm()
  expect(await screen.findByText(/Try again tomorrow/)).toBeVisible()
  expect(href(/Open in Gmail/)).toMatch(/ana%40rd\.example/)
})

it('says when a company has no email, and takes it back', async () => {
  const post = vi
    .spyOn(api, 'post')
    .mockResolvedValue({ address: null, source: null, page: null, none_exists: true })
  const remove = vi
    .spyOn(api, 'delete')
    .mockResolvedValue({ address: null, source: null, page: null, none_exists: false })
  show(null, {}, '')
  fireEvent.click(await screen.findByRole('button', { name: 'They have no email' }))
  expect(await screen.findByText(/You said they have no email/)).toBeInTheDocument()
  expect(post).toHaveBeenCalledExactlyOnceWith('/applications/1/contact/none')
  // They can still write, such as to an address found later.
  expect(screen.getByRole('button', { name: 'Write email' })).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Remind me again' }))
  expect(await screen.findByRole('button', { name: 'They have no email' })).toBeInTheDocument()
  expect(remove).toHaveBeenCalledExactlyOnceWith('/applications/1/contact/none')
})

it('keeps what you wrote when you then say they have no email', async () => {
  vi.spyOn(api, 'post').mockResolvedValue({
    address: null,
    source: null,
    page: null,
    none_exists: true,
  })
  show(null)
  fireEvent.change(await screen.findByLabelText('Message'), { target: { value: 'My own words' } })
  fireEvent.click(await screen.findByRole('button', { name: 'They have no email' }))
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: 'They have no email' })).toBeNull(),
  )
  expect(screen.getByLabelText('Message')).toHaveValue('My own words')
  await waitFor(() => expect(screen.getByLabelText('To')).toHaveFocus())
})

it('keeps what you write while that is being saved', async () => {
  let save: (answer: unknown) => void = () => {}
  vi.spyOn(api, 'post').mockReturnValue(new Promise((resolve) => (save = resolve)))
  show(null)
  fireEvent.click(await screen.findByRole('button', { name: 'They have no email' }))
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'My own words' } })
  save({ address: null, source: null, page: null, none_exists: true })
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Saving…' })).toBeNull())
  await waitFor(() => expect(screen.getByLabelText('To')).toHaveFocus())
  expect(screen.getByLabelText('Message')).toHaveValue('My own words')
})

it('doesn’t offer it while you clear a known address to type another', async () => {
  show('ana@rd.example')
  await waitFor(() => expect(screen.getByLabelText('To')).toHaveValue('ana@rd.example'))
  fireEvent.change(screen.getByLabelText('To'), { target: { value: '' } })
  expect(screen.queryByRole('button', { name: 'They have no email' })).toBeNull()
})
