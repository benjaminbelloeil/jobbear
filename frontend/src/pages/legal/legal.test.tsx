import { screen, within } from '@testing-library/react'

import { renderWithProviders } from '../../test/utils'
import AiReads from '../../components/legal/AiReads'
import { LEGAL } from './legal'
import Privacy from './Privacy'
import PrivacyEs from './PrivacyEs'
import Terms from './Terms'
import TermsEs from './TermsEs'

beforeEach(() => {
  window.scrollTo = vi.fn()
})

describe('Privacy policy', () => {
  it('names every company that handles email', () => {
    renderWithProviders(<Privacy />, { route: '/privacy' })
    for (const name of [
      'Railway',
      'Cloudflare',
      'Google (Gemini API)',
      'Anthropic (Claude API)',
      'Resend',
      'Polar',
    ]) {
      expect(screen.getByText(name, { selector: 'dt' })).toBeInTheDocument()
    }
  })

  it.each([
    ['English', Privacy, /no analytics/],
    ['Spanish', PrivacyEs, /ni herramientas de analítica/],
  ])('discloses the visit counter in %s', (_language, Page, oldClaim) => {
    renderWithProviders(<Page />)
    expect(screen.getByText(/Cloudflare Web Analytics/)).toBeInTheDocument()
    expect(screen.queryByText(oldClaim)).toBeNull()
  })

  it.each([
    ['English', Privacy, /Limited Use requirements/],
    ['Spanish', PrivacyEs, /Uso Limitado \(Limited Use\)/],
  ])('says in %s that it follows Google’s data policy', (_language, Page, statement) => {
    renderWithProviders(<Page />)
    const paragraph = screen.getByText(statement, { selector: 'p' })
    expect(within(paragraph).getByRole('link')).toHaveAttribute('href', LEGAL.googleUserData)
  })

  it('says how to export or delete your data', () => {
    renderWithProviders(<Privacy />, { route: '/privacy' })
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'href',
      '/settings?tab=account',
    )
  })
})

describe('Terms', () => {
  it('covers refunds and automatic renewal', () => {
    renderWithProviders(<Terms />, { route: '/terms' })
    expect(screen.getByRole('heading', { name: 'Refunds' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Automatic renewal' })).toBeInTheDocument()
    expect(screen.getByText(/Each person can do this once/)).toBeInTheDocument()
  })
})

it.each([
  ['Privacy', Privacy, 'On this page'],
  ['Terms', Terms, 'On this page'],
  ['Privacidad', PrivacyEs, 'En esta página'],
  ['Términos', TermsEs, 'En esta página'],
])('%s: every link in the contents leads to a section', (_name, Page, label) => {
  const { container } = renderWithProviders(<Page />)
  const contents = screen.getByRole('navigation', { name: label })
  for (const link of within(contents).getAllByRole('link')) {
    expect(container.querySelector(link.getAttribute('href')!)).not.toBeNull()
  }
})

it.each([
  ['privacy', Privacy, PrivacyEs],
  ['terms', Terms, TermsEs],
])('the Spanish %s page has the same sections as the English one', (_name, English, Spanish) => {
  const ids = (Page: typeof English) => {
    const { container, unmount } = renderWithProviders(<Page />)
    const found = [...container.querySelectorAll('main section')].map((section) => section.id)
    unmount()
    return found
  }
  expect(ids(Spanish)).toEqual(ids(English))
})

it('links each page to its other language', () => {
  renderWithProviders(<Terms />, { route: '/terms' })
  expect(screen.getByRole('link', { name: 'Español' })).toHaveAttribute('href', '/terminos')
})

it.each([
  ['Privacy', Privacy, `Last updated ${LEGAL.privacyUpdated.en}`],
  ['Terms', Terms, `Last updated ${LEGAL.termsUpdated.en}`],
  ['Privacidad', PrivacyEs, `Última actualización: ${LEGAL.privacyUpdated.es}`],
  ['Términos', TermsEs, `Última actualización: ${LEGAL.termsUpdated.es}`],
])('%s shows its own date', (_name, Page, date) => {
  renderWithProviders(<Page />)
  expect(screen.getByText(date, { exact: false })).toBeInTheDocument()
})

it('is only published once every blank is filled in', () => {
  const complete = LEGAL.operator && LEGAL.address && LEGAL.country && LEGAL.phone
  expect(LEGAL.draft || Boolean(complete)).toBe(true)
})

describe('what the AI reads', () => {
  const before = { ...LEGAL }
  afterEach(() => Object.assign(LEGAL, before))

  it('announces the change while still describing today', () => {
    LEGAL.aiReadsWholeEmail = false
    LEGAL.aiReadsWholeEmailFrom = { en: 'January 10, 2027', es: '10 de enero de 2027' }
    renderWithProviders(<AiReads lang="en" />)
    renderWithProviders(<AiReads lang="es" />)
    expect(screen.getByText('subject and the first 500 characters')).toBeInTheDocument()
    expect(screen.getByText('From January 10, 2027')).toBeInTheDocument()
    expect(screen.getByText('A partir del 10 de enero de 2027')).toBeInTheDocument()
  })

  it('describes the whole email once it is on', () => {
    LEGAL.aiReadsWholeEmail = true
    renderWithProviders(<AiReads lang="en" />)
    renderWithProviders(<AiReads lang="es" />)
    expect(screen.getByText('subject and the whole text')).toBeInTheDocument()
    expect(screen.getByText('asunto y el texto completo')).toBeInTheDocument()
    expect(screen.queryByText(/500/)).not.toBeInTheDocument()
  })
})
