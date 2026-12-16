import { fireEvent, screen } from '@testing-library/react'

import { tokenStorage } from '../api/client'
import { mockFetch, renderWithProviders } from '../test/utils'
import type { ImportResult } from '../types'
import NotionImport from './NotionImport'

const result = (changes: Partial<ImportResult>): ImportResult => ({
  dry_run: true,
  created: 0,
  companies_created: 0,
  duplicates: 0,
  filled: 0,
  skipped: 0,
  warnings: [],
  ...changes,
})

const csv = new File(['Company,Position,Status,Application Date\n'], 'export_all.csv', {
  type: 'text/csv',
})

function choose(file: File) {
  fireEvent.change(screen.getByLabelText('Import from Notion (CSV)'), {
    target: { files: [file] },
  })
}

describe('NotionImport', () => {
  beforeEach(() => tokenStorage.set('t'))

  it('previews without saving, then imports the same file for real', async () => {
    const fetchMock = mockFetch({
      'POST /import/notion': () => {
        const last = fetchMock.mock.calls.at(-1)!
        const dryRun = new URL(String(last[0])).searchParams.get('dry_run') === 'true'
        return {
          body: result({
            dry_run: dryRun,
            created: 5,
            companies_created: 4,
            duplicates: 2,
            filled: 1,
            warnings: [{ row: 3, message: "unknown Source 'X', using OTHER" }],
          }),
        }
      },
    })
    renderWithProviders(<NotionImport />)

    choose(csv)

    expect(await screen.findByText('Nothing is saved yet. This file:')).toBeInTheDocument()
    expect(screen.getByText('Adds 5 applications, with 4 new companies.')).toBeInTheDocument()
    expect(
      screen.getByText('2 rows are already in JobBear; fills in missing details on 1 of them.'),
    ).toBeInTheDocument()
    expect(screen.getByText('1 note on specific rows')).toBeInTheDocument()

    // The file goes up as multipart form data, not JSON.
    const [, init] = fetchMock.mock.calls[0]!
    expect(init?.body).toBeInstanceOf(FormData)
    expect((init?.headers as Record<string, string>)['Content-Type']).toBeUndefined()

    fireEvent.click(screen.getByRole('button', { name: 'Import 5 applications' }))

    expect(
      await screen.findByText('Imported: 5 new applications, details filled in on 1.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Imported 5 new applications.')

    // "Import another file" puts focus back on the (always-mounted) file picker.
    fireEvent.click(screen.getByRole('button', { name: 'Import another file' }))
    expect(screen.getByLabelText('Import from Notion (CSV)')).toHaveFocus()
    const urls = fetchMock.mock.calls.map(([url]) => new URL(String(url)).search)
    expect(urls).toEqual(['?dry_run=true', '?dry_run=false'])
  })

  it('says so when everything is already imported, and offers no import button', async () => {
    mockFetch({ 'POST /import/notion': { body: result({ duplicates: 255 }) } })
    renderWithProviders(<NotionImport />)

    choose(csv)

    expect(await screen.findByText('Everything in it is already in JobBear.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Import/ })).not.toBeInTheDocument()
  })

  it('shows the server’s reason when the file is wrong', async () => {
    mockFetch({
      'POST /import/notion': {
        status: 422,
        body: { detail: 'The file is missing column(s): Position, Application Date.' },
      },
    })
    renderWithProviders(<NotionImport />)

    choose(csv)

    expect(
      await screen.findByText('The file is missing column(s): Position, Application Date.'),
    ).toBeInTheDocument()
  })

  it('is a note, not a form, in the demo', () => {
    vi.stubEnv('VITE_DEMO', 'true')
    renderWithProviders(<NotionImport />)
    expect(screen.getByText(/demo runs on sample data/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Import from Notion (CSV)')).not.toBeInTheDocument()
  })
})

describe('NotionImport › picker edge cases', () => {
  beforeEach(() => tokenStorage.set('t'))

  it('cancelling the picker clears the old preview', async () => {
    mockFetch({ 'POST /import/notion': { body: result({ created: 2 }) } })
    renderWithProviders(<NotionImport />)

    choose(csv)
    expect(await screen.findByText('Adds 2 applications.')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Choose another file'), { target: { files: [] } })

    expect(screen.queryByText('Adds 2 applications.')).not.toBeInTheDocument()
  })
})
