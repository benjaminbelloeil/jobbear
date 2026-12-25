import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { api } from '../api/client'
import { extensionKey, keepExtensionKey } from '../lib/extensionLink'
import ConnectExtension from './ConnectExtension'

const HASH = 'ab12cd'.padEnd(64, '0')

beforeEach(() => {
  vi.spyOn(api, 'get').mockResolvedValue({ email: 'alex@example.com' })
})
afterEach(() => {
  cleanup()
  sessionStorage.clear()
  vi.restoreAllMocks()
})

function open(address: string) {
  window.history.replaceState(null, '', address)
  keepExtensionKey()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <ConnectExtension />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

it('connects only after you press Connect, and shows the code to compare', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({ id: 1, created_at: '2026-12-25' })
  open(`/connect-extension#key=${HASH}`)

  expect(window.location.hash).toBe('')
  expect(screen.getByText('AB1-2CD')).toBeTruthy()
  expect(await screen.findByText(/alex@example.com/)).toBeTruthy()
  expect(post).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
  expect(await screen.findByRole('heading', { name: 'Connected' })).toBeTruthy()
  expect(post).toHaveBeenCalledWith('/extension/connections', { key_hash: HASH })
  expect(extensionKey()).toBeNull()
})

it('has nothing to connect without a proper key', () => {
  open('/connect-extension#key=nonsense')
  expect(screen.getByRole('heading', { name: 'Start from the extension' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull()
})
