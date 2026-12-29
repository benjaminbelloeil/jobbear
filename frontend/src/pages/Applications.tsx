import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import ApplicationRow from '../components/ApplicationRow'
import Icon from '../components/Icon'
import Select from '../components/form/Select'
import PageHeader from '../components/PageHeader'
import Pagination from '../components/Pagination'
import PipelineBoard from '../components/PipelineBoard'
import { ApplicationsEmpty, ApplicationsNoMatch } from '../components/states/empties'
import PageState from '../components/states/PageState'
import { ApplicationsSkeleton } from '../components/states/skeletons'
import StatusFilterChips from '../components/StatusFilterChips'
import { useApplications, useCompanies } from '../hooks/useApplications'
import { APPLICATION_STATUSES, type ApplicationStatus } from '../types'

const COLUMNS = ['Company', 'Position', 'Status', 'Next step', 'Applied', 'Last activity']
const PAGE_SIZE = 25
/** The board's columns. Accepted and withdrawn are rare, so they stay in the table view. */
const BOARD_STATUSES: ApplicationStatus[] = [
  'APPLIED',
  'OA',
  'INTERVIEWING',
  'OFFER',
  'REJECTED',
  'GHOSTED',
]
/** The board shows one page of the API's maximum size, most recently active first. */
const BOARD_LIMIT = 100

type View = 'table' | 'board'

/**
 * Filters live in the URL (?status=OA&status=APPLIED&needs_you=1&page=2), so a filtered list
 * survives a refresh, can be bookmarked, and Back undoes a filter change. Anything invalid in
 * the URL is ignored rather than sent to the API.
 */
function readFilters(params: URLSearchParams) {
  const status = params
    .getAll('status')
    .filter((value): value is ApplicationStatus =>
      (APPLICATION_STATUSES as readonly string[]).includes(value),
    )
  const company = Number(params.get('company'))
  const page = Number(params.get('page'))
  return {
    status,
    q: params.get('q') ?? '',
    needsYou: params.get('needs_you') === '1',
    companyId: Number.isInteger(company) && company > 0 ? company : undefined,
    page: Number.isInteger(page) && page > 1 ? page : 1,
  }
}

export default function Applications() {
  // View choice is purely visual, so it lives here, not in the URL.
  const [view, setView] = useState<View>('table')
  const [params, setParams] = useSearchParams()
  const { status, q, needsYou, companyId, page } = readFilters(params)
  const filtered = status.length > 0 || q.trim() !== '' || needsYou || companyId !== undefined

  const list = useApplications({
    status,
    q,
    needs_you: needsYou,
    company_id: companyId,
    page,
    page_size: PAGE_SIZE,
  })
  // Only the count, for the filter itself: how many are waiting for you, whatever is shown.
  const waiting = useApplications({ needs_you: true, page_size: 1 }).data?.total ?? 0
  const companies = useCompanies()

  /** Change some filters; any filter change goes back to page 1. */
  const update = (next: {
    status?: ApplicationStatus[]
    needsYou?: boolean
    companyId?: number | null
    page?: number
  }) => {
    const out = new URLSearchParams()
    for (const value of next.status ?? status) out.append('status', value)
    if (q) out.set('q', q)
    if (next.needsYou ?? needsYou) out.set('needs_you', '1')
    const company = next.companyId === undefined ? companyId : next.companyId
    if (company) out.set('company', String(company))
    if (next.page && next.page > 1) out.set('page', String(next.page))
    setParams(out)
  }
  const toggleStatus = (value: ApplicationStatus) =>
    update({
      status: status.includes(value) ? status.filter((s) => s !== value) : [...status, value],
    })
  const clearFilters = () => setParams(new URLSearchParams())

  const total = list.data?.total ?? 0
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE))
  // ?page=99 on a 2-page list: go to the last page instead of showing an empty table.
  useEffect(() => {
    if (list.isSuccess && !list.isPlaceholderData && page > lastPage) {
      const next = new URLSearchParams(params)
      if (lastPage > 1) next.set('page', String(lastPage))
      else next.delete('page')
      setParams(next, { replace: true })
    }
  }, [list.isSuccess, list.isPlaceholderData, page, lastPage, params, setParams])
  // With no filters and on page 1, a failed load replaces the page. With filters or a later
  // page, the error shows under the filter row, so they stay on screen and can be changed back.
  const narrowed = filtered || page > 1
  const failedHere = narrowed && list.isError
  // Only "no applications at all" is the empty page; "nothing matches" keeps the filters on
  // screen so you can undo them.
  const noApplicationsYet = list.isSuccess && !list.isPlaceholderData && total === 0 && !filtered

  return (
    <PageState
      isLoading={list.isPending}
      error={narrowed ? null : list.error}
      onRetry={() => void list.refetch()}
      isEmpty={noApplicationsYet}
      skeleton={<ApplicationsSkeleton />}
      empty={<ApplicationsEmpty />}
      what="your applications"
    >
      <PageHeader
        title="Applications"
        description={
          filtered
            ? `${total} ${total === 1 ? 'application matches' : 'applications match'} these filters.`
            : `${total} ${total === 1 ? 'application' : 'applications'}, newest first.`
        }
        actions={
          <>
            <div
              role="group"
              aria-label="View"
              className="flex rounded-control border border-birch-300 bg-birch-50 p-0.5"
            >
              {(['table', 'board'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={view === option}
                  onClick={() => setView(option)}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm transition-colors duration-150 ${
                    view === option ? 'bg-bark text-birch-50' : 'text-bark-700 hover:text-bark'
                  }`}
                >
                  <Icon name={option === 'table' ? 'list' : 'board'} size={16} />
                  {option === 'table' ? 'Table' : 'Board'}
                </button>
              ))}
            </div>
            <Link to="/applications/new" className="btn-honey">
              <Icon name="plus" size={16} />
              New application
            </Link>
          </>
        }
      />

      <SearchBox />

      {view === 'board' ? (
        <Board q={q} />
      ) : (
        <>
          <div className="mb-5 flex flex-col gap-3 2xl:flex-row 2xl:items-center 2xl:justify-between">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={needsYou}
                onClick={() => update({ needsYou: !needsYou })}
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
                  needsYou
                    ? 'border-bark bg-bark text-birch-50'
                    : 'border-honey/60 bg-honey-50 text-honey-800 hover:border-honey-600'
                }`}
              >
                <Icon name="pencil" size={14} />
                Needs you{' '}
                {waiting > 0 && <span className="font-semibold tabular-nums">{waiting}</span>}
              </button>
              <StatusFilterChips selected={status} onToggle={toggleStatus} />
            </div>
            <Select
              label="Company"
              searchable
              hideLabel
              icon="building"
              value={companyId ? String(companyId) : ''}
              onChange={(value) => update({ companyId: value ? Number(value) : null })}
              options={[
                { value: '', label: 'All companies' },
                ...(companies.data ?? []).map((company) => ({
                  value: String(company.id),
                  label: company.name,
                })),
              ]}
              className="sm:max-w-xs 2xl:w-72"
            />
          </div>

          {failedHere ? (
            <p
              role="alert"
              className="rounded-control bg-berry-50/60 px-4 py-6 text-center text-sm text-berry"
            >
              These applications didn’t load.{' '}
              <button
                type="button"
                onClick={() => void list.refetch()}
                className="font-semibold underline-offset-4 hover:underline"
              >
                Try again
              </button>
            </p>
          ) : total === 0 ? (
            <ApplicationsNoMatch onClear={clearFilters} />
          ) : (
            <div className="overflow-hidden panel">
              <div className="overflow-x-auto">
                <table
                  aria-label="Applications"
                  aria-busy={list.isPlaceholderData || undefined}
                  className={`min-w-full text-sm transition-opacity duration-150 ${
                    list.isPlaceholderData ? 'opacity-60' : ''
                  }`}
                >
                  <thead className="border-b border-birch-200 bg-birch">
                    <tr>
                      {COLUMNS.map((column) => (
                        <th
                          key={column}
                          scope="col"
                          className="px-4 py-3 text-left font-medium whitespace-nowrap text-bark-500"
                        >
                          {column}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-birch-200">
                    {list.data?.items.map((app) => (
                      <ApplicationRow key={app.id} application={app} />
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={page}
                pageSize={PAGE_SIZE}
                total={total}
                onPageChange={(next) => update({ page: next })}
              />
            </div>
          )}
        </>
      )}
    </PageState>
  )
}

const SEARCH_DELAY_MS = 250

/** Finds applications as you type. The words live in the URL (?q=), like the other filters. */
function SearchBox() {
  const [params, setParams] = useSearchParams()
  const saved = params.get('q') ?? ''
  // What is being typed, until it reaches the URL. null: nothing, so the URL decides.
  const [draft, setDraft] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  // When the URL changes, it wins: "Clear filters" and Back must not be undone by an old draft.
  // Except for letters typed while this box's own last search was on its way there.
  const [seen, setSeen] = useState(saved)
  const [sent, setSent] = useState(saved)
  if (seen !== saved) {
    setSeen(saved)
    if (saved !== sent || draft === saved) setDraft(null)
  }
  const value = draft ?? saved

  useEffect(() => {
    const wanted = draft?.trim() ? draft : ''
    if (draft === null || wanted === saved) return
    const timer = setTimeout(() => {
      setSent(wanted)
      // Replace, so Back leaves the page instead of undoing one letter at a time.
      setParams(
        (current) => {
          const next = new URLSearchParams(current)
          if (wanted) next.set('q', wanted)
          else next.delete('q')
          next.delete('page')
          return next
        },
        { replace: true },
      )
    }, SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [draft, saved, setParams])

  return (
    <div role="search" className="field-group mb-4">
      <Icon name="search" size={17} className="field-icon" />
      <input
        ref={input}
        type="search"
        aria-label="Search applications"
        placeholder="Search by company or role"
        maxLength={100}
        value={value}
        onChange={(event) => setDraft(event.target.value)}
        className="field pr-11 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            setDraft('')
            input.current?.focus()
          }}
          className="absolute top-1/2 right-1 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-control text-bark-500 hover:text-bark"
        >
          <Icon name="x" size={16} />
        </button>
      )}
    </div>
  )
}

/** The board: every application (up to the API's page limit), grouped by status. */
function Board({ q }: { q: string }) {
  const board = useApplications({ q, sort: '-last_activity_at', page_size: BOARD_LIMIT })
  if (board.isPending) {
    return (
      <p role="status" className="text-sm text-bark-500">
        Loading the board…
      </p>
    )
  }
  if (board.error) {
    return (
      <p role="alert" className="text-sm text-berry">
        The board didn’t load.{' '}
        <button type="button" className="underline" onClick={() => void board.refetch()}>
          Try again
        </button>
      </p>
    )
  }
  const items = board.data?.items ?? []
  const columns = BOARD_STATUSES.map((status) => ({
    status,
    applications: items.filter((app) => app.status === status),
  }))
  return (
    <>
      {(board.data?.total ?? 0) > BOARD_LIMIT && (
        <p className="mb-3 text-sm text-bark-500">
          Showing the {BOARD_LIMIT} most recently active applications.
        </p>
      )}
      <PipelineBoard columns={columns} />
    </>
  )
}
