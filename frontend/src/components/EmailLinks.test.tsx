import { render, screen } from '@testing-library/react'

import EmailLinks from './EmailLinks'

it('names each link by what it is for, and only makes web links clickable', () => {
  const found = { sender: 'Nimbus <jobs@nimbus.example>', found_at: '2026-12-20T10:00:00Z' }
  render(
    <EmailLinks
      links={[
        { kind: 'SCHEDULING', url: 'https://calendly.com/nimbus/screen', ...found },
        { kind: 'OTHER', url: 'https://t.example/1', text: 'Start the interview', ...found },
        { kind: 'OTHER', url: 'javascript:alert(1)', ...found },
      ]}
    />,
  )
  const [link, named, ...others] = screen.getAllByRole('link')
  expect(others).toHaveLength(0)
  expect(link).toHaveAttribute('href', 'https://calendly.com/nimbus/screen')
  expect(link).toHaveTextContent('Booking or meeting link')
  expect(link).toHaveTextContent('calendly.com')
  // The words are the sender's, so the real site always stays next to them.
  expect(named).toHaveTextContent('Start the interview')
  expect(named).toHaveTextContent('t.example')
})
