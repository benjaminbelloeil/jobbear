import { expect, it } from 'vitest'

import { originalEmail } from './originalEmail'

it('finds the exact email in Gmail and Apple Mail', () => {
  expect(originalEmail('<a+b/1@mail.acme.example>', 'Your offer')).toEqual({
    gmail: 'https://mail.google.com/mail/#search/rfc822msgid%3Aa%2Bb%2F1%40mail.acme.example',
    appleMail: 'message://%3Ca%2Bb%2F1%40mail.acme.example%3E',
  })
})

it.each([undefined, '', '<missing-1@jobbear>', '<sha256-1@jobbear>', '<gmail-1@jobbear.local>'])(
  'searches Gmail for the subject with %s, which no mailbox knows',
  (id) => {
    expect(originalEmail(id, 'Your "offer"')).toEqual({
      gmail: 'https://mail.google.com/mail/#search/subject%3A%22Your%20%20offer%22',
      appleMail: null,
    })
    expect(originalEmail(id, '')).toEqual({ gmail: null, appleMail: null })
  },
)
