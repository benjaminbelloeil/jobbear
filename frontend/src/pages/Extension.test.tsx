import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { api } from '../api/client'
import type { ExtensionAnswer } from '../lib/extensionBridge'
import Extension from './Extension'

const HASH = 'ab12cd'.padEnd(64, '0')
const CONNECTED = { email: 'alex@example.com' }
let asked: string[] = []
let stop = () => {}

/** Stands in for extension/site.js and background.js. */
function install(answers: Record<string, ExtensionAnswer>) {
  document.documentElement.dataset.jobbearExtension = '1.2.0'
  const answer = ({ data }: MessageEvent) => {
    const { to, id, ask } = data as { to?: string; id: string; ask: string }
    if (to !== 'jobbear-extension') return
    asked.push(ask)
    const reply = { from: 'jobbear-extension', id, answer: answers[ask] }
    // jsdom's postMessage leaves `source` empty; browsers fill it in.
    window.dispatchEvent(new MessageEvent('message', { data: reply, source: window }))
  }
  window.addEventListener('message', answer)
  stop = () => window.removeEventListener('message', answer)
}

function open() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Extension />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  asked = []
  vi.spyOn(api, 'get').mockResolvedValue([])
})
afterEach(() => {
  cleanup()
  stop()
  delete document.documentElement.dataset.jobbearExtension
  vi.restoreAllMocks()
})

it('offers the download without the extension', () => {
  open()
  expect(screen.getByRole('link', { name: 'Download the extension' })).toHaveAttribute(
    'href',
    '/jobbear-extension.zip',
  )
  expect(screen.getByRole('heading', { name: 'Load the folder' })).toBeInTheDocument()
})

it('connects a browser that just got it, without a click', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({})
  install({ hello: { offer: HASH }, connected: CONNECTED })
  open()
  expect(await screen.findByText('This browser is connected')).toBeInTheDocument()
  expect(post).toHaveBeenCalledWith('/extension/connections', { key_hash: HASH })
  expect(asked).toEqual(['hello', 'connected'])
})

it('stays disconnected until you press Connect', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({})
  install({ hello: { unknown: false }, connect: { offer: HASH }, connected: CONNECTED })
  open()
  const button = await screen.findByRole('button', { name: 'Connect this browser' })
  expect(post).not.toHaveBeenCalled()
  fireEvent.click(button)
  expect(await screen.findByText(/alex@example.com/)).toBeInTheDocument()
  expect(post).toHaveBeenCalledTimes(1)
})
