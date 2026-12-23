import { render, screen } from '@testing-library/react'

import EmailLinks from './EmailLinks'

it('names each link by what it is for, and only makes web links clickable', () => {
  const found = { sender: 'Nimbus <jobs@nimbus.example>', found_at: '2026-12-20T10:00:00Z' }
  render(
    <EmailLinks
      links={[
        { kind: 'SCHEDULING', url: 'https://calendly.com/nimbus/screen', ...found },
        { kind: 'OTHER', url: 'javascript:alert(1)', ...found },
      ]}
    />,
  )
  const [link, ...others] = screen.getAllByRole('link')
  expect(others).toHaveLength(0)
  expect(link).toHaveAttribute('href', 'https://calendly.com/nimbus/screen')
  expect(link).toHaveTextContent('Booking or meeting link')
  expect(link).toHaveTextContent('calendly.com')
})
