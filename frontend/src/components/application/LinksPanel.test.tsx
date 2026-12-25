import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { api } from '../../api/client'
import { typedLink } from '../../lib/webLink'
import LinksPanel from './LinksPanel'

beforeEach(() => {
  vi.spyOn(api, 'get').mockResolvedValue([
    { kind: 'POSTING', url: 'https://www.linkedin.com/jobs/view/42/' },
    { kind: 'ADDED', id: 7, url: 'https://github.com/me/test', text: 'Take-home' },
  ])
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LinksPanel appId={1} />
    </QueryClientProvider>,
  )
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('lists the job posting, and only your own links can be removed', async () => {
  const remove = vi.spyOn(api, 'delete').mockResolvedValue(undefined)
  expect(await screen.findByRole('link', { name: /Job posting/ })).toHaveAttribute(
    'href',
    'https://www.linkedin.com/jobs/view/42/',
  )
  const buttons = screen.getAllByRole('button', { name: /^Remove/ })
  expect(buttons).toHaveLength(1)
  fireEvent.click(buttons[0]!)
  await waitFor(() => expect(remove).toHaveBeenCalledWith('/applications/1/links/7'))
})

it('adds a link, and refuses what isn’t one', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({})
  fireEvent.click(screen.getByRole('button', { name: 'Add link' }))
  fireEvent.change(screen.getByLabelText('Link'), { target: { value: 'my notes' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save link' }))
  expect(screen.getByRole('alert')).toHaveTextContent('isn’t a web address')
  expect(post).not.toHaveBeenCalled()

  fireEvent.change(screen.getByLabelText('Link'), { target: { value: 'github.com/me' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save link' }))
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith('/applications/1/links', {
      url: 'https://github.com/me',
      label: null,
    }),
  )
  await waitFor(() => expect(screen.queryByLabelText('Link')).toBeNull())
})

it('never makes a script a link', () => {
  expect(typedLink('javascript:alert(1)')).toBeNull()
  expect(typedLink('')).toBeNull()
  expect(typedLink(' http://a.example/x ')).toBe('http://a.example/x')
})
