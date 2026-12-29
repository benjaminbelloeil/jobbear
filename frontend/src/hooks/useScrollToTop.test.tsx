import { act, cleanup, render } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { useScrollToTop } from './useScrollToTop'

function Page() {
  useScrollToTop()
  return null
}

const scrollTo = vi.fn()
beforeEach(() => {
  scrollTo.mockClear()
  vi.stubGlobal('scrollTo', scrollTo)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function open(path: string) {
  const router = createMemoryRouter([{ path: '*', element: <Page /> }], { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return (to: string | number, replace = false) =>
    act(() => (typeof to === 'number' ? router.navigate(to) : router.navigate(to, { replace })))
}

it('opens another page at the top, also when it replaces this one', async () => {
  const go = open('/applications')
  expect(scrollTo).not.toHaveBeenCalled()
  await go('/applications/1')
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 0, behavior: 'instant' })
  // What deleting an application does.
  await go('/applications', true)
  expect(scrollTo).toHaveBeenCalledTimes(2)
})

it('leaves Back to the browser, which returns to where you were', async () => {
  const go = open('/applications')
  await go('/applications/1')
  scrollTo.mockClear()
  await go(-1)
  expect(scrollTo).not.toHaveBeenCalled()
})

it('stays put when only the filters or the tab change', async () => {
  const go = open('/applications')
  await go('/applications?status=OA', true)
  await go('/applications?status=OA&page=2')
  expect(scrollTo).not.toHaveBeenCalled()
})

it('leaves a link to a section alone', async () => {
  const go = open('/dashboard')
  await go('/settings#goals')
  expect(scrollTo).not.toHaveBeenCalled()
})
