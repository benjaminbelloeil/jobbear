import { expect, it } from 'vitest'

import { makeApplication } from '../test/fixtures'
import { findEmailPrompt, findPostingPrompt } from './aiPrompts'

const company = {
  id: 1,
  name: 'Nimbus',
  domain: 'nimbus.example',
  website: null,
  location: null,
  created_at: '2026-12-01T09:00:00Z',
}
const app = makeApplication({
  position: 'API Engineer',
  company,
  job_url: 'https://nimbus.example/jobs/4',
  location: null,
  remote: false,
  notes: 'They pay badly',
})

it('says what the job is, leaves out what is unknown, and asks for no guesses', () => {
  const prompt = findEmailPrompt([app])
  expect(prompt).toContain(
    'Company: Nimbus\nWebsite: nimbus.example\nRole: API Engineer\nJob posting',
  )
  expect(prompt).not.toContain('Location')
  expect(prompt).toContain('Never guess')
})

it('asks about several companies at once', () => {
  const acme = makeApplication({ position: 'Designer', company: { ...company, name: 'Acme' } })
  const prompt = findEmailPrompt([app, acme])
  expect(prompt).toContain('1.\nCompany: Nimbus')
  expect(prompt).toContain('2.\nCompany: Acme')
})

it('asks for the posting word for word, and never shares your notes', () => {
  const prompt = findPostingPrompt(app)
  expect(prompt).toContain('https://nimbus.example/jobs/4')
  expect(prompt).toContain('word for word')
  expect(prompt + findEmailPrompt([app])).not.toContain('They pay badly')
})
