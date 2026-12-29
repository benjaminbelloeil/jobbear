import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it } from 'vitest'

import NeedsYouList, { type NeedsYouItem } from './NeedsYouList'

afterEach(cleanup)

const item = (id: number, changes: Partial<NeedsYouItem>): NeedsYouItem => ({
  id,
  applicationId: id,
  action: 'Step',
  who: 'Company',
  what: 'role',
  when: 'Today',
  tone: 'bark',
  ...changes,
})

it('shows your own steps before follow-ups, even older steps', () => {
  render(
    <MemoryRouter>
      <NeedsYouList
        items={[
          item(1, { when: 'Since Mon 2 Nov', daysWaiting: 40 }),
          item(2, { writeEmail: true }),
          item(3, {}),
        ]}
      />
    </MemoryRouter>,
  )
  expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
    '/applications/3',
    '/applications/1',
    '/applications/2#write',
  ])
})
