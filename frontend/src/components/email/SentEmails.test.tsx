import { fireEvent, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

import { renderWithProviders } from '../../test/utils'
import type { SentEmail } from '../../types'
import SentEmails from './SentEmails'

const waiting: SentEmail = {
  id: 1,
  application_id: 4,
  company: 'Nimbus',
  position: 'Engineer',
  to: 'ana@nimbus.example',
  subject: 'Following up',
  sent_at: '2026-12-10T10:00:00Z',
  sure: true,
  reply: null,
}
const reply = {
  email_id: 9,
  application_id: 4,
  sender: 'Ana <ana@nimbus.example>',
  received_at: '2026-12-12T10:00:00Z',
}

it('says which ones wait, and which may not have gone out', () => {
  renderWithProviders(<SentEmails emails={[waiting, { ...waiting, id: 2, sure: false }]} />)
  expect(screen.getByText('No reply yet')).toBeInTheDocument()
  expect(screen.getByText('May not have gone out')).toBeInTheDocument()
  expect(screen.queryByText('Read the reply')).toBeNull()
})

it('leads to the reply, also one still in the Inbox', () => {
  renderWithProviders(
    <SentEmails
      emails={[
        { ...waiting, reply },
        { ...waiting, id: 2, company: 'Acme', reply: { ...reply, application_id: null } },
      ]}
    />,
  )
  expect(screen.getAllByText(/^Answered/)).toHaveLength(2)
  expect(screen.getByRole('link', { name: 'Read the reply from Nimbus' })).toHaveAttribute(
    'href',
    '/applications/4?email=9',
  )
  expect(screen.getByRole('link', { name: 'Read the reply from Acme' })).toHaveAttribute(
    'href',
    '/inbox',
  )
})

it('opens the reply in place on the application’s own page', () => {
  const onOpenReply = vi.fn()
  renderWithProviders(<SentEmails emails={[{ ...waiting, reply }]} onOpenReply={onOpenReply} />)
  fireEvent.click(screen.getByRole('button', { name: 'Read the reply' }))
  expect(onOpenReply).toHaveBeenCalledWith(9)
})
