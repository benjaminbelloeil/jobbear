import { afterEach, expect, it, vi } from 'vitest'

import { demoApi } from './demoApi'

afterEach(() => {
  vi.useRealTimers()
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

it('keeps the reminders of two companies apart when both emails go out at once', () => {
  const [first, second] = demoApi.dueFollowUps().map((row) => row.application.id)
  const send = (id: number) => {
    demoApi.sendEmail(id, { to: 'a@b.example', subject: 'Hello' })
    return demoApi.sentEmails(id)[0]!
  }
  vi.useFakeTimers()
  const one = send(first!)
  const two = send(second!)
  expect(one.sent_at).toBe(two.sent_at)
  vi.advanceTimersByTime(60_000)
  const later = send(second!)
  demoApi.forgetSentEmail(one.id)
  demoApi.forgetSentEmail(later.id)
  expect(demoApi.application(second!).followed_up_at).toBe(two.sent_at)
})
