import { fireEvent, screen } from '@testing-library/react'

import { renderWithProviders } from '../test/utils'
import type { Forwarding } from '../types'
import { ForwardingGuide } from './ForwardingSetup'

const ADDRESS = 'u-abc123@in.jobbear.org'
const data: Forwarding = {
  enabled: true,
  address: ADDRESS,
  confirmation: null,
  last_email_at: null,
}
const show = () => renderWithProviders(<ForwardingGuide data={data} address={ADDRESS} />)
const steps = () => screen.getAllByRole('listitem').map((item) => item.textContent ?? '')

describe('ForwardingGuide', () => {
  it('starts with only job emails, and puts your words in the Gmail filter', () => {
    show()
    expect(screen.getByRole('radio', { name: /Only job emails/ })).toBeChecked()
    fireEvent.change(screen.getByLabelText(/Words to look for/), {
      target: { value: 'interview, Nimbus Labs' },
    })
    expect(steps().join(' ')).toContain('subject:("interview" OR "Nimbus Labs")')
    expect(steps().join(' ')).toContain('Create filter')

    fireEvent.click(screen.getByRole('button', { name: 'Use the suggested words' }))
    expect(steps().join(' ')).toContain('"your application"')
  })

  it('explains how to send everything, and what that shares', () => {
    show()
    fireEvent.click(screen.getByRole('radio', { name: /Every email/ }))
    expect(screen.queryByLabelText(/Words to look for/)).not.toBeInTheDocument()
    expect(steps().join(' ')).toContain('Forward a copy of incoming mail to')
    expect(steps().join(' ')).not.toContain('subject:(')
    expect(screen.getByText(/stores a copy of every email you forward/)).toBeInTheDocument()
  })

  it.each(['Outlook', 'Other'])('has steps for %s in both modes, with the address', (provider) => {
    show()
    fireEvent.click(screen.getByRole('button', { name: provider }))
    expect(steps().join(' ')).toContain(ADDRESS)
    fireEvent.click(screen.getByRole('radio', { name: /Every email/ }))
    expect(steps().join(' ')).toContain(ADDRESS)
  })
})
