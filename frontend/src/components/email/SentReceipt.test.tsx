import { render, screen } from '@testing-library/react'

import SentReceipt from './SentReceipt'

it('opens and closes where scrolling answers with a promise, as in newer Chrome', () => {
  const scroll = vi.fn(() => Promise.resolve())
  Element.prototype.scrollIntoView = scroll as never
  const { unmount } = render(
    <SentReceipt sent={{ to: 'ana@acme.example', subject: 'Hello' }} note="" onClose={vi.fn()} />,
  )
  expect(screen.getByText('Sent to ana@acme.example.')).toBeInTheDocument()
  expect(scroll).toHaveBeenCalledOnce()
  expect(unmount).not.toThrow()
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
})
