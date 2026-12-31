import { fireEvent, screen } from '@testing-library/react'

import { mockFetch, renderWithProviders } from '../../test/utils'
import type { ApplicationEmail } from '../../types'
import EmailsPanel from './EmailsPanel'

const email: ApplicationEmail = {
  id: 7,
  message_id: '<offer-1@acme.example>',
  sender: '"Ana Ruiz" <ana@acme.example>',
  subject: 'Your offer',
  snippet: 'We are happy to',
  received_at: '2026-12-03T10:00:00Z',
  classification: 'OFFER',
}

const show = (open: number | null, changes: Partial<ApplicationEmail> = {}) => {
  mockFetch({ 'GET /emails/7/body': { body: { body_text: 'We are happy to offer you the job.' } } })
  const onOpen = vi.fn()
  renderWithProviders(
    <EmailsPanel emails={[{ ...email, ...changes }]} failed={false} open={open} onOpen={onOpen} />,
  )
  return onOpen
}

it('lists who wrote, and opens the email', () => {
  const onOpen = show(null)
  expect(screen.getByText('Ana Ruiz')).toBeInTheDocument()
  expect(screen.queryByText(/ana@acme/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /Your offer/ }))
  expect(onOpen).toHaveBeenCalledWith(7)
})

it('leads to the original, where the attachments are', async () => {
  show(7)
  expect(await screen.findByText('We are happy to offer you the job.')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /Open in Gmail/ })).toHaveAttribute(
    'href',
    'https://mail.google.com/mail/#search/rfc822msgid%3Aoffer-1%40acme.example',
  )
})

it('gives the search for the apps that can’t open one email', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { ...navigator, userAgent: 'Mac', clipboard: { writeText } })
  show(7, { message_id: '<missing-1@jobbear>' })
  expect(screen.queryByRole('link', { name: /Apple Mail/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Outlook' }))
  expect(await screen.findByText(/Copied. Paste this in Outlook’s search box/)).toBeInTheDocument()
  expect(writeText).toHaveBeenCalledWith('subject:"Your offer"')
  expect(screen.getByRole('link', { name: /Open Outlook/ })).toHaveAttribute(
    'href',
    'https://outlook.live.com/mail/0/',
  )
  vi.unstubAllGlobals()
})

it('shows the search to copy by hand when the browser won’t', async () => {
  show(7)
  fireEvent.click(screen.getByRole('button', { name: 'Yahoo' }))
  expect(
    await screen.findByText(/^Copy this, then paste it in Yahoo’s search box/),
  ).toBeInTheDocument()
  expect(screen.getAllByText('Your offer').length).toBeGreaterThan(1)
})

it('names only the mailbox that has the original, when that is known', () => {
  show(7, { forwarded_from: 'outlook', message_id: '<1@x.prod.outlook.com>' })
  expect(screen.getByRole('button', { name: 'Find it in Outlook' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: /Gmail/ })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Yahoo' })).toBeNull()
})
