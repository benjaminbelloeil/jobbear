import { focusManager } from '@tanstack/react-query'
import { waitFor } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'

import { mockFetch, renderWithProviders } from '../test/utils'
import type { ApplicationFilters } from '../types'
import { useApplications } from './useApplications'

function Probe({ filters }: { filters: ApplicationFilters }) {
  useApplications(filters)
  return null
}

afterEach(() => focusManager.setFocused(undefined))

it.each([
  [{ needs_you: true }, 2],
  [{}, 1],
])('coming back to the tab looks again only at what needs you: %o', async (filters, calls) => {
  const mock = mockFetch({
    'GET /applications': { body: { items: [], total: 0, page: 1, page_size: 25 } },
  })
  const { client } = renderWithProviders(<Probe filters={filters} />)
  await waitFor(() => expect(client.isFetching()).toBe(0))
  expect(mock).toHaveBeenCalledTimes(1)
  focusManager.setFocused(false)
  focusManager.setFocused(true)
  await waitFor(() => expect(client.isFetching()).toBe(0))
  expect(mock).toHaveBeenCalledTimes(calls)
})
