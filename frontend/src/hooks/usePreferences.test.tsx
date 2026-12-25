import { waitFor } from '@testing-library/react'

import { mockFetch, renderWithProviders } from '../test/utils'
import { useTimeZoneSync } from './usePreferences'

const HERE = Intl.DateTimeFormat().resolvedOptions().timeZone

function Probe() {
  useTimeZoneSync()
  return null
}

const patches = (mock: ReturnType<typeof mockFetch>) =>
  mock.mock.calls.filter(([, init]) => init?.method === 'PATCH').map(([, init]) => init?.body)

it('tells the server the time zone once, when it doesn’t know it', async () => {
  const mock = mockFetch({
    'GET /preferences': { body: { time_zone: null } },
    'PATCH /preferences': { body: { time_zone: HERE } },
  })
  renderWithProviders(<Probe />)
  await waitFor(() => expect(patches(mock)).toEqual([JSON.stringify({ time_zone: HERE })]))
})

it('stays quiet when the server already has it', async () => {
  const mock = mockFetch({ 'GET /preferences': { body: { time_zone: HERE } } })
  const { client } = renderWithProviders(<Probe />)
  await waitFor(() => expect(client.isFetching()).toBe(0))
  expect(patches(mock)).toEqual([])
})
