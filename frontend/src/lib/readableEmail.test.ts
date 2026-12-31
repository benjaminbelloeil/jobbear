import { expect, it } from 'vitest'

import { readableEmail } from './readableEmail'

it('shows where a link goes instead of its whole address', () => {
  const track = `https://www.linkedin.com/comm/feed/?lipi=${'a'.repeat(300)}`
  expect(readableEmail(`Sent\n\n\n\n[LinkedIn] <${track}>\nSee ${track}\n`)).toBe(
    'Sent\n\n[LinkedIn] (linkedin.com)\nSee (linkedin.com)',
  )
})

it('keeps a short link and the rest as they are', () => {
  const text = 'Pick a time: https://cal.example/ana\nAna <ana@acme.example>'
  expect(readableEmail(text)).toBe(text)
})
