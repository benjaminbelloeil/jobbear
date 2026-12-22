import { gmailFilter, HIRING_SENDERS, parseKeywords } from './forwardingFilter'

describe('parseKeywords', () => {
  it('splits on commas and lines, trims, and drops blanks and repeats', () => {
    expect(parseKeywords(' interview,  your   application ,\noffer,,Interview')).toEqual([
      'interview',
      'your application',
      'offer',
    ])
  })

  it('removes characters that would break a Gmail search', () => {
    expect(parseKeywords('"job offer", (remote) {x}')).toEqual(['job offer', 'remote x'])
  })
})

describe('gmailFilter', () => {
  it('quotes each word, so phrases stay together', () => {
    expect(gmailFilter(['interview', 'job offer'])).toBe(
      `from:(${HIRING_SENDERS.join(' OR ')}) OR subject:("interview" OR "job offer")`,
    )
  })

  it('still catches hiring tools with no words', () => {
    expect(gmailFilter([])).toBe(`from:(${HIRING_SENDERS.join(' OR ')})`)
  })
})
