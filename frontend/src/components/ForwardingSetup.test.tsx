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
const show = (overrides: Partial<Forwarding> = {}) =>
  renderWithProviders(<ForwardingGuide data={{ ...data, ...overrides }} address={ADDRESS} />)
const setup = () => screen.getByRole('region', { name: 'Setup steps' })
const openStep = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

describe('ForwardingGuide', () => {
  it('starts with only job emails, and puts your words in the Gmail filter', () => {
    show()
    expect(screen.getByRole('radio', { name: /Only job emails/ })).toBeChecked()
    const input = screen.getByLabelText(/Words to look for/)
    fireEvent.change(input, { target: { value: 'Nimbus Labs' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.click(screen.getByRole('button', { name: 'Remove assessment' }))

    openStep('Create a filter')
    expect(setup()).toHaveTextContent('"job offer" OR "Nimbus Labs")')
    expect(setup()).not.toHaveTextContent('"assessment"')

    fireEvent.click(screen.getByRole('button', { name: 'Use the suggested words' }))
    expect(setup()).toHaveTextContent('"assessment"')
    expect(setup()).not.toHaveTextContent('Nimbus Labs')
  })

  it('walks through one step at a time and moves the focus along', () => {
    show()
    expect(screen.getByRole('button', { name: /Add your JobBear address/ })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Done, next step' }))
    const second = screen.getByRole('button', { name: 'Confirm it’s yours' })
    expect(second).toHaveAttribute('aria-expanded', 'true')
    expect(second).toHaveFocus()
    expect(screen.getByRole('status')).toHaveTextContent('Watching for Gmail’s confirmation')
  })

  it('opens on the confirmation when Gmail has sent one', () => {
    show({
      confirmation: {
        code: '123456789',
        link: 'https://mail.google.com/confirm',
        received_at: '2026-12-22T10:00:00Z',
      },
    })
    expect(screen.getByRole('link', { name: /Confirm in Gmail/ })).toHaveAttribute(
      'href',
      'https://mail.google.com/confirm',
    )
    expect(screen.getByText('123456789')).toBeInTheDocument()
  })

  it('explains how to send everything, and what that shares', () => {
    show()
    fireEvent.click(screen.getByRole('radio', { name: /Every email/ }))
    expect(screen.queryByLabelText(/Words to look for/)).not.toBeInTheDocument()
    expect(screen.getByText(/stores a copy of every email you forward/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create a filter' })).not.toBeInTheDocument()
    openStep('Turn forwarding on')
    expect(setup()).toHaveTextContent('Forward a copy of incoming mail to')
  })

  it.each([
    [/Outlook/, 'Forward the matches', 'Turn on forwarding'],
    [/Something else/, 'Forward to JobBear', 'Forward to JobBear'],
  ])('has steps for %s in both modes, with the address', (provider, words, all) => {
    show()
    fireEvent.click(screen.getByRole('radio', { name: provider }))
    openStep(words)
    expect(setup()).toHaveTextContent(ADDRESS)
    fireEvent.click(screen.getByRole('radio', { name: /Every email/ }))
    openStep(all)
    expect(setup()).toHaveTextContent(ADDRESS)
  })
})
