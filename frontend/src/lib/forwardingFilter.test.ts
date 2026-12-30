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

describe('job emails in Spanish', () => {
  const caught = (text: string) =>
    DEFAULT_KEYWORDS.some((word) => text.toLowerCase().includes(word))

  it.each([
    'Hemos recibido tu postulación',
    'Gracias por postularte al puesto de Desarrollador Backend',
    'Su candidatura en Velamar',
    'Confirmamos tu entrevista para el jueves',
    'Proceso de selección Velamar',
    'Prueba técnica - Lumbre Digital',
    'Hemos decidido continuar con otros candidatos',
    'Compartimos la carta oferta',
  ])('are caught by the words: %s', (text) => {
    expect(caught(text)).toBe(true)
  })

  it.each([
    '8 empleos nuevos para ti: nuevas vacantes en Guadalajara',
    'Consejos para tu próxima entrevista',
    'Oferta especial: curso de Python',
    'Tu solicitud de crédito fue aprobada',
  ])('are not confused with other email: %s', (text) => {
    expect(caught(text)).toBe(false)
  })

  it('leaves the filter short enough for Gmail, which stops at 1,500 characters', () => {
    expect(gmailFilter(DEFAULT_KEYWORDS).length).toBeLessThan(1500)
  })
})
