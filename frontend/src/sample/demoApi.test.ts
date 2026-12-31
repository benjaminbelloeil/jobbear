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

it('puts the reminder back when you remove a sent email', () => {
  const { id, followed_up_at } = demoApi.dueFollowUps()[0]!.application
  const due = () => demoApi.dueFollowUps().some((row) => row.application.id === id)
  demoApi.sendEmail(id, { to: 'a@b.example', subject: 'Hello' })
  expect(due()).toBe(false)
  demoApi.forgetSentEmail(demoApi.sentEmails(id)[0]!.id)
  expect(due()).toBe(true)
  expect(demoApi.application(id).followed_up_at).toBe(followed_up_at)
})
