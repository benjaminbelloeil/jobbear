import { screen } from '@testing-library/react'

import { tokenStorage } from '../api/client'
import { makeEmail } from '../test/fixtures'
import { mockFetch, renderWithProviders } from '../test/utils'
import Inbox from './Inbox'

describe('Inbox', () => {
  beforeEach(() => tokenStorage.set('t'))

  it('lists the review queue from GET /emails/review', async () => {
    mockFetch({
      'GET /emails/review': {
        body: [makeEmail({ id: 1, subject: 'OA invite' }), makeEmail({ id: 2, subject: 'Hello' })],
      },
    })
    renderWithProviders(<Inbox />)
    expect(await screen.findByText('OA invite')).toBeInTheDocument()
    expect(screen.getByText('2 emails need a decision.')).toBeInTheDocument()
  })

  it('shows inbox zero when the queue is empty', async () => {
    mockFetch({ 'GET /emails/review': { body: [] } })
    renderWithProviders(<Inbox />)
    expect(await screen.findByText('Inbox zero. The bear approves.')).toBeInTheDocument()
  })
})
