import { DEFAULT_KEYWORDS, gmailFilter, HIRING_SENDERS, parseKeywords } from './forwardingFilter'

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
      `from:(${HIRING_SENDERS.join(' OR ')}) OR "interview" OR "job offer"`,
    )
  })

  it('still catches hiring tools with no words', () => {
    expect(gmailFilter([])).toBe(`from:(${HIRING_SENDERS.join(' OR ')})`)
  })
})

describe('a finished test or interview', () => {
  it.each(['Thank you for completing your interview', 'We received your assessment'])(
    'is caught by the words: %s',
    (subject) => {
      expect(DEFAULT_KEYWORDS.some((word) => subject.toLowerCase().includes(word))).toBe(true)
    },
  )
})

describe('LinkedIn Easy Apply', () => {
  // The only email about an Easy Apply comes from LinkedIn itself, not from a hiring tool.
  it.each([
    'Alex, your application was sent to Sur Labs',
    'Your application was viewed by Sur Labs',
    'Your application to Product Engineer at Sur Labs',
  ])('is caught by the words: %s', (subject) => {
    expect(DEFAULT_KEYWORDS.some((word) => subject.toLowerCase().includes(word))).toBe(true)
  })

  it('leaves out the reminder about saved jobs', () => {
    const subject = 'alex, apply now to your saved jobs'
    expect(DEFAULT_KEYWORDS.some((word) => subject.includes(word))).toBe(false)
  })
})
