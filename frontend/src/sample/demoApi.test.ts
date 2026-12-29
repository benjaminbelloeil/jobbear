import { afterEach, expect, it } from 'vitest'

import { demoApi } from './demoApi'

afterEach(() => {
  demoApi.updatePreferences({ follow_up_after_days: 7 })
})

it('counts follow-ups in "needs you" only once they are due', () => {
  const granite = () =>
    demoApi
      .applications({ needs_you: true, page_size: 100 })
      .items.some((app) => app.company?.name === 'Granite Cloud')
  expect(granite()).toBe(false)
  demoApi.updatePreferences({ follow_up_after_days: 3 })
  expect(granite()).toBe(true)
})
