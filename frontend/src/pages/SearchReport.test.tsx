import { screen } from '@testing-library/react'

import { makeSource, makeSummary } from '../test/fixtures'
import { mockFetch, renderWithProviders } from '../test/utils'
import SearchReport from './SearchReport'

/** jsdom has no canvas. This one records the text drawn on it, which is what we care about. */
function recordCanvasText() {
  const drawn: string[] = []
  const context = new Proxy(
    {
      fillText: (text: string) => drawn.push(text),
      measureText: (text: string) => ({ width: text.length * 30 }),
    } as Record<string, unknown>,
    { get: (target, key: string) => target[key] ?? (() => {}) },
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    context as unknown as CanvasRenderingContext2D,
  )
  return drawn
}

function renderReport(applications: number) {
  mockFetch({
    'GET /stats/summary': {
      body: makeSummary({ total: applications, response_rate: 0.25, interview_rate: 0 }),
    },
    'GET /stats/sources': {
      body: [makeSource({ source: 'LINKEDIN', applications, response_rate: 0.25 })],
    },
  })
  renderWithProviders(<SearchReport />, { route: '/report' })
}

describe('SearchReport', () => {
  it('says "too early to tell" on the image and what to do about it', async () => {
    const drawn = recordCanvasText()
    renderReport(8)

    expect(await screen.findByRole('img', { name: /too early to tell/i })).toBeInTheDocument()
    expect(screen.getByText(/try a second channel/i)).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Download image' })).toBeEnabled()
    expect(drawn.join(' ')).toContain('Too early to tell what gets me replies.')
  })

  it('asks for a first application instead of drawing an empty report', async () => {
    recordCanvasText()
    renderReport(0)

    expect(await screen.findByRole('link', { name: /add an application/i })).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: /too early/i })).not.toBeInTheDocument()
  })
})
