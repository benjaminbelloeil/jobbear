import { screen, within } from '@testing-library/react'

import { en } from '../components/landing/copy/en'
import { es } from '../components/landing/copy/es'
import { renderPage } from '../entry-server'
import { renderWithProviders } from '../test/utils'
import LandingEs from './LandingEs'

/** Every piece of text in a language's copy, however deep. */
function texts(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (value && typeof value === 'object') return Object.values(value).flatMap(texts)
  return []
}

test('no sentence was left in English', () => {
  const companies = ['Northwind Labs', 'Halcyon Data']
  const english = new Set(texts(en).filter((text) => text.includes(' ')))
  expect(texts(es).filter((text) => english.has(text) && !companies.includes(text))).toEqual([])
})

test('says the app is in English before asking anyone to sign up', () => {
  renderWithProviders(<LandingEs />, { route: '/es' })
  const hero = screen.getByRole('heading', { level: 1 }).closest('section')!
  expect(within(hero).getByText(/la app está en inglés/)).toBeInTheDocument()
  for (const button of screen.getAllByRole('link', { name: 'Empieza gratis' })) {
    expect(button).toHaveAttribute('href', '/login?new')
  }
})

test('links to the Spanish legal pages and back to the English page', () => {
  renderWithProviders(<LandingEs />, { route: '/es' })
  expect(screen.getByRole('link', { name: 'Privacidad' })).toHaveAttribute('href', '/privacidad')
  expect(screen.getByRole('link', { name: 'Términos' })).toHaveAttribute('href', '/terminos')
  for (const link of screen.getAllByRole('link', { name: 'English' })) {
    expect(link).toHaveAttribute('href', '/')
  }
})

test('writes dollars as US$, because "$" alone means pesos in Mexico', () => {
  const html = renderPage('/es')
  expect(html).toContain('US$9')
  expect(html).not.toMatch(/>\$(9|12|19|29)</)
})

test('tells the browser the page is in Spanish, and undoes it on the way out', () => {
  const { unmount } = renderWithProviders(<LandingEs />, { route: '/es' })
  expect(document.documentElement.lang).toBe('es')
  unmount()
  expect(document.documentElement.lang).toBe('en')
})

// Hosted JobBear can send from Gmail but can't read it; only a self-hosted install can.
test('neither language says JobBear reads your Gmail', () => {
  for (const copy of [en, es]) {
    const steps = texts([copy.how, copy.scenes]).join(' ')
    expect(steps).not.toMatch(/read-only|solo lectura/i)
  }
})
