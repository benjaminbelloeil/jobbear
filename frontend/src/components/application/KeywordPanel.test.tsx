import { screen } from '@testing-library/react'

import { readPdfText } from '../../lib/renderPdf'
import { makeApplication, makeResume } from '../../test/fixtures'
import { mockFetch, renderWithProviders } from '../../test/utils'
import KeywordPanel from './KeywordPanel'

vi.mock('../../lib/renderPdf', () => ({ readPdfText: vi.fn() }))

const POSTING = 'We use Python, Docker and Kafka.'
const routes = {
  'GET /resumes': { body: [makeResume({ id: 7, name: 'Backend v3' })] },
  'GET /resumes/7/file': { body: {} },
}
const show = (posting_text: string | null, resume_id: number | null = 7) =>
  renderWithProviders(<KeywordPanel app={makeApplication({ posting_text, resume_id })} />)

it('compares the saved posting with the resume that was sent', async () => {
  mockFetch(routes)
  vi.mocked(readPdfText).mockResolvedValue('Python and Docker')
  show(POSTING)
  expect(await screen.findByText('67%')).toBeInTheDocument()
  expect(screen.getByText('2 of 3 skills')).toBeInTheDocument()
  expect(screen.getByText('Not in your resume').nextElementSibling).toHaveTextContent('Kafka')
})

it.each([
  [null, 7, 'No posting to compare'],
  ['Be kind and curious.', 7, 'No skills found'],
  [POSTING, null, 'Which resume did you send?'],
])('says what is missing (%s, resume %s)', async (posting, resume, title) => {
  mockFetch(routes)
  show(posting, resume)
  expect(await screen.findByText(title)).toBeInTheDocument()
})

it('says when the PDF has no text, instead of 0%', async () => {
  mockFetch(routes)
  vi.mocked(readPdfText).mockResolvedValue('')
  show(POSTING)
  expect(await screen.findByText('No text in this PDF')).toBeInTheDocument()
})

it('offers another try when the resume can’t be read', async () => {
  mockFetch(routes)
  vi.mocked(readPdfText).mockRejectedValue(new Error('broken file'))
  show(POSTING)
  expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument()
})
