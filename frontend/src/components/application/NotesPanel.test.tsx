import { act, fireEvent, screen } from '@testing-library/react'

import { tokenStorage } from '../../api/client'
import { makeApplication } from '../../test/fixtures'
import { renderWithProviders } from '../../test/utils'
import NotesPanel from './NotesPanel'

describe('NotesPanel', () => {
  beforeEach(() => tokenStorage.set('t'))

  it('saves trimmed notes and keeps what you typed while it was saving', async () => {
    let answer: (r: Response) => void = () => {}
    let sent: unknown
    vi.stubGlobal(
      'fetch',
      vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
        sent = JSON.parse(String(init?.body))
        return new Promise<Response>((resolve) => {
          answer = resolve
        })
      }),
    )
    renderWithProviders(<NotesPanel app={makeApplication({ notes: null })} />)
    const box = screen.getByLabelText('Notes')

    fireEvent.change(box, { target: { value: ' Call Lea ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save notes' }))
    // Keep typing while the save is in flight.
    fireEvent.change(box, { target: { value: ' Call Lea on Monday' } })
    await act(async () => {
      answer(new Response(JSON.stringify(makeApplication({ notes: 'Call Lea' }))))
      await Promise.resolve()
    })

    expect(sent).toEqual({ notes: 'Call Lea' })
    expect(box).toHaveValue(' Call Lea on Monday')
  })
})
