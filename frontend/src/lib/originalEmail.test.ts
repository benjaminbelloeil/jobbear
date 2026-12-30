import { expect, it } from 'vitest'

import { originalEmail } from './originalEmail'

it('finds the exact email in Gmail and Apple Mail', () => {
  expect(originalEmail('<a+b/1@mail.acme.example>')).toEqual({
    gmail: 'https://mail.google.com/mail/#search/rfc822msgid%3Aa%2Bb%2F1%40mail.acme.example',
    appleMail: 'message://%3Ca%2Bb%2F1%40mail.acme.example%3E',
  })
})

it.each([undefined, '', '<missing-1@jobbear>', '<sha256-1@jobbear>', '<gmail-1@jobbear.local>'])(
  'has no link for %s, which no mailbox knows',
  (id) => expect(originalEmail(id)).toBeNull(),
)
