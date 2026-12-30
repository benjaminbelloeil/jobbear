import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'

import { api, ApiError } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { leaveToConnect } from '../auth/connectMailbox'
import ConnectMailbox from './ConnectMailbox'

function open(query: string) {
  const client = new QueryClient()
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/auth/gmail${query}`]}>
        <Routes>
          <Route path="/auth/gmail" element={<ConnectMailbox provider="gmail" />} />
          <Route path="/applications/7" element={<p>Application 7</p>} />
          <Route path="/follow-ups" element={<p>Follow-ups page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return client
}
const leave = (back: string) =>
  leaveToConnect({ url: 'https://g.example', flow: 'note' }, back, () => {})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  sessionStorage.clear()
})

it('finishes the connection and goes back to where you were', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({
    providers: ['gmail'],
    mailboxes: [{ id: 1, provider: 'gmail', email: 'a@b.example' }],
  })
  leave('/applications/7#write')
  open('?code=c&state=s')
  expect(await screen.findByText('Application 7')).toBeInTheDocument()
  expect(post).toHaveBeenCalledWith('/mailbox/connect/finish', {
    code: 'c',
    state: 's',
    flow: 'note',
  })
})

it('never goes to another website', async () => {
  vi.spyOn(api, 'post').mockResolvedValue({
    providers: ['gmail'],
    mailboxes: [{ id: 1, provider: 'gmail', email: 'a@b.example' }],
  })
  leave('//evil.example')
  open('?code=c&state=s')
  expect(await screen.findByText('Follow-ups page')).toBeInTheDocument()
})

it('says when you cancelled, without asking the server', () => {
  const post = vi.spyOn(api, 'post')
  open('?error=access_denied')
  expect(screen.getByRole('alert')).toHaveTextContent('Gmail isn’t connected')
  expect(post).not.toHaveBeenCalled()
})

it('says when the box for sending was left empty', async () => {
  vi.spyOn(api, 'post').mockRejectedValue(new ApiError(403, 'permission'))
  leave('/follow-ups')
  open('?code=c&state=s')
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('tick it'))
})

it('understands an API with one mailbox, while a deploy is halfway', async () => {
  vi.spyOn(api, 'post').mockResolvedValue({
    providers: ['gmail'],
    provider: 'gmail',
    email: 'a@b.example',
  })
  leave('/follow-ups')
  const client = open('?code=c&state=s')
  expect(await screen.findByText('Follow-ups page')).toBeInTheDocument()
  expect(client.getQueryData(queryKeys.mailbox.all)).toEqual({
    providers: ['gmail'],
    mailboxes: [{ id: 0, provider: 'gmail', email: 'a@b.example' }],
  })
})
