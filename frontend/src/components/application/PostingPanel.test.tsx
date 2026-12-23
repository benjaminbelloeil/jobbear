import { fireEvent, screen } from '@testing-library/react'

import { tokenStorage } from '../../api/client'
import { makeApplication } from '../../test/fixtures'
import { mockFetch, renderWithProviders } from '../../test/utils'
import PostingPanel from './PostingPanel'

describe('PostingPanel', () => {
  beforeEach(() => tokenStorage.set('t'))

  it('takes a posting pasted after the application was logged', async () => {
    let sent: unknown
    mockFetch({
      'PATCH /applications/1': (body) => {
        sent = body
        return { body: makeApplication({ posting_text: 'Build APIs' }) }
      },
    })
    renderWithProviders(<PostingPanel app={makeApplication()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Paste the posting' }))
    fireEvent.change(screen.getByLabelText('Job description'), {
      target: { value: ' Build APIs ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save posting' }))
    await screen.findByRole('button', { name: 'Paste the posting' })
    expect(sent).toEqual({ posting_text: 'Build APIs' })
  })

  it('says so when the text is too long, instead of cutting it', () => {
    const fetchMock = mockFetch({})
    renderWithProviders(<PostingPanel app={makeApplication({ posting_text: 'Old' })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit posting' }))
    fireEvent.change(screen.getByLabelText('Job description'), {
      target: { value: 'x'.repeat(30_001) },
    })
    expect(screen.getByRole('alert')).toHaveTextContent('Keep it under')
    fireEvent.click(screen.getByRole('button', { name: 'Save posting' }))
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
