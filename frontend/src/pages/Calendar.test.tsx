import { fireEvent, screen, waitFor, within } from '@testing-library/react'

import { tokenStorage } from '../api/client'
import { toDay } from '../lib/calendar'
import { mockFetch, renderWithProviders } from '../test/utils'
import type { CalendarItem, CalendarQuestion } from '../types'
import Calendar from './Calendar'

/** Today at this local time, as the API would send it. */
const todayAt = (hours: number, minutes = 0) => {
  const date = new Date()
  date.setHours(hours, minutes, 0, 0)
  return date.toISOString()
}
const TODAY = toDay(new Date())
const time = (iso: string) =>
  new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(iso))

const interview: CalendarItem = {
  id: 1,
  kind: 'INTERVIEW',
  title: '<b>Technical</b> screen',
  application_id: 7,
  company: 'Nimbus',
  position: 'Backend Engineer',
  // The day in UTC can be another one: the exact time decides where it goes.
  day: '2020-01-01',
  starts_at: todayAt(14),
  ends_at: null,
  link: 'https://meet.google.com/abc-defg-hij',
}
const question: CalendarQuestion = {
  id: 5,
  kind: 'INTERVIEW',
  title: null,
  application_id: 7,
  company: 'Nimbus',
  position: 'Backend Engineer',
  day: TODAY,
  starts_at: null,
  ends_at: null,
  local_time: '15:30:00',
  doubt: 'NO_TIME_ZONE',
  sender: 'Dana <dana@nimbus.example>',
  quote: 'Can we talk at 3:30 PM?',
  current: null,
  cancels: false,
}

const today = () => screen.getByText('Today').closest('li') as HTMLElement
const show = (body: object) => mockFetch({ 'GET /calendar': { body } })

describe('Calendar', () => {
  beforeEach(() => tokenStorage.set('t'))

  it('shows an application to finish today, next to its follow-up', async () => {
    const workedOut = {
      ...interview,
      id: null,
      title: null,
      day: TODAY,
      starts_at: null,
      link: null,
    }
    show({
      events: [
        { ...workedOut, kind: 'APPLICATION' },
        { ...workedOut, kind: 'FOLLOW_UP' },
      ],
      questions: [],
    })
    renderWithProviders(<Calendar />)
    const item = await within(await waitFor(today)).findByRole('link', {
      name: /Finish application/,
    })
    expect(item).toHaveTextContent('Still to do')
    expect(item).toHaveAttribute('href', '/applications/7')
    expect(within(today()).queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument()
    expect(within(today()).getByRole('link', { name: /Write email\s*to Nimbus/ })).toHaveAttribute(
      'href',
      '/applications/7#write',
    )
  })

  it('puts an interview on its day, with its application and its call', async () => {
    show({ events: [interview], questions: [] })
    renderWithProviders(<Calendar />)
    expect(screen.getByText('Loading your calendar…')).toBeInTheDocument()

    // The sender wrote the title: it stays text.
    expect(await screen.findByText('<b>Technical</b> screen')).toBeInTheDocument()
    const day = within(today())
    expect(day.getByText(time(todayAt(14)))).toBeInTheDocument()
    expect(day.getByRole('link', { name: /Technical/ })).toHaveAttribute('href', '/applications/7')
    const call = day.getByRole('link', { name: /Join call/ })
    expect(call).toHaveAttribute('href', 'https://meet.google.com/abc-defg-hij')
    expect(call).toHaveAttribute('rel', 'noopener noreferrer')
    expect(screen.queryByText('Nothing scheduled yet')).not.toBeInTheDocument()
  })

  it('never links to anything but a web page', async () => {
    show({ events: [{ ...interview, link: 'javascript:alert(1)' }], questions: [] })
    renderWithProviders(<Calendar />)
    await screen.findByRole('link', { name: /Technical/ })
    expect(screen.queryByRole('link', { name: /Join call/ })).not.toBeInTheDocument()
  })

  it('says what a deadline and a day without a time mean', async () => {
    const day = { ...interview, day: TODAY, title: null }
    show({
      events: [
        { ...day, id: 1, kind: 'ASSESSMENT', starts_at: todayAt(17) },
        { ...day, id: 2, kind: 'DECISION', starts_at: null },
        { ...day, id: 3, starts_at: null },
        { ...day, id: null, kind: 'FOLLOW_UP', starts_at: null, link: null },
      ],
      questions: [],
    })
    renderWithProviders(<Calendar />)
    expect(await screen.findByText(`By ${time(todayAt(17))}`)).toBeInTheDocument()
    expect(screen.getByText('Due this day')).toBeInTheDocument()
    expect(screen.getByText('Time not given')).toBeInTheDocument()
    expect(screen.getByText('Any time')).toBeInTheDocument()
    // A follow-up isn't stored, so there is nothing to remove.
    expect(screen.getAllByRole('button', { name: /^Remove/ })).toHaveLength(3)
  })

  it('offers to try again when the calendar can’t be read', async () => {
    mockFetch({ 'GET /calendar': { status: 500, body: { detail: 'Down' } } })
    renderWithProviders(<Calendar />)
    expect(await screen.findByRole('button', { name: /Try again/ })).toBeInTheDocument()
  })

  it('asks about an unsure date, then puts it on the week as the user’s own time', async () => {
    let data = { events: [] as CalendarItem[], questions: [question] }
    const sent: unknown[] = []
    mockFetch({
      'GET /calendar': () => ({ body: data }),
      'POST /calendar/5/confirm': (body) => {
        sent.push(body)
        const added = { ...interview, id: 5, title: null, starts_at: todayAt(15, 30) }
        data = { events: [added], questions: [] }
        return { status: 204 }
      },
    })
    renderWithProviders(<Calendar />)
    expect(await screen.findByText('Check this date')).toBeInTheDocument()
    expect(screen.getByText(/doesn’t say which time zone/)).toBeInTheDocument()
    expect(within(today()).queryByText('Interview')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Add to calendar/ }))
    expect(await within(today()).findByText('Interview')).toBeInTheDocument()
    expect(sent).toEqual([{ day: TODAY, starts_at: todayAt(15, 30) }])
    expect(screen.queryByText('Check this date')).not.toBeInTheDocument()
    expect(screen.getByText(/on your calendar for/)).toBeInTheDocument()
    expect(document.activeElement).toHaveAttribute('id', 'week-title')
  })

  it('lets the user correct the time, or keep only the day', async () => {
    const sent: unknown[] = []
    mockFetch({
      'GET /calendar': { body: { events: [], questions: [question] } },
      'POST /calendar/5/confirm': (body) => {
        sent.push(body)
        return { status: 422, body: { detail: 'No.' } }
      },
    })
    renderWithProviders(<Calendar />)
    fireEvent.click(await screen.findByRole('button', { name: /^Change/ }))
    const field = screen.getByLabelText(/Time/)
    expect(field).toHaveValue('15:30')

    fireEvent.change(field, { target: { value: '09:15' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save this date' }))
    await waitFor(() => expect(sent).toEqual([{ day: TODAY, starts_at: todayAt(9, 15) }]))
    // A refused answer keeps the form, with the reason.
    expect(await screen.findByText('No.')).toBeInTheDocument()

    fireEvent.change(field, { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save this date' }))
    await waitFor(() => expect(sent[1]).toEqual({ day: TODAY }))
  })

  it('shows a change next to what the calendar says now', async () => {
    const current = { day: TODAY, starts_at: todayAt(14) }
    show({
      events: [interview],
      questions: [
        { ...question, id: 5, local_time: null, starts_at: todayAt(16), current },
        { ...question, id: 6, local_time: null, current, cancels: true, doubt: 'UNKNOWN_SENDER' },
      ],
    })
    renderWithProviders(<Calendar />)
    expect(await screen.findByText('Check these 2 dates')).toBeInTheDocument()
    expect(screen.getAllByText(/On your calendar now/)).toHaveLength(2)
    expect(screen.getByRole('button', { name: /Move it/ })).toBeInTheDocument()
    expect(screen.getByText('Called off')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Remove from calendar/ })).toBeInTheDocument()
    expect(screen.getByText(/doesn’t know this sender/)).toBeInTheDocument()
  })

  it('removes a wrong event, after asking once', async () => {
    let events = [interview]
    const fetchMock = mockFetch({
      'GET /calendar': () => ({ body: { events, questions: [] } }),
      'POST /calendar/1/dismiss': () => {
        events = []
        return { status: 204 }
      },
    })
    renderWithProviders(<Calendar />)
    fireEvent.click(await screen.findByRole('button', { name: /^Remove/ }))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Remove it' }))
    expect(await screen.findByText('Nothing scheduled yet')).toBeInTheDocument()
    expect(screen.getByText(/removed from your calendar/)).toBeInTheDocument()
  })

  it('shows an unsure date on the day it has here, not where the sender is', async () => {
    const elsewhere = { ...question, day: '2020-01-01', local_time: null, starts_at: todayAt(16) }
    show({ events: [], questions: [elsewhere] })
    renderWithProviders(<Calendar />)
    await screen.findByText('Check this date')
    const here = new Intl.DateTimeFormat(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }).format(new Date())
    expect(screen.getByText(here)).toBeInTheDocument()
  })

  it('sends one answer at a time, and shows a failure beside its own date', async () => {
    const other = { ...question, id: 6, company: 'Fernhill' }
    const fetchMock = mockFetch({
      'GET /calendar': { body: { events: [], questions: [question, other] } },
      'POST /calendar/5/confirm': { status: 500, body: { detail: 'Down' } },
    })
    renderWithProviders(<Calendar />)
    const first = await screen.findByRole('button', { name: /Add to calendar.*Nimbus/ })
    first.focus()
    fireEvent.click(first)
    fireEvent.click(first)
    fireEvent.click(screen.getByRole('button', { name: /Add to calendar.*Fernhill/ }))
    await waitFor(() =>
      expect(
        within(first.closest('li') as HTMLElement).getByRole('alert'),
      ).not.toBeEmptyDOMElement(),
    )
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1)
    expect(first).toHaveFocus()
  })

  it('keeps this week out of “later”, and the focus on the page, when moving around', async () => {
    const nextWeek = new Date()
    nextWeek.setDate(nextWeek.getDate() + 7)
    show({
      events: [interview, { ...interview, id: 2, starts_at: nextWeek.toISOString() }],
      questions: [],
    })
    renderWithProviders(<Calendar />)
    fireEvent.click(await screen.findByRole('button', { name: 'Previous week' }))
    fireEvent.click(screen.getByRole('button', { name: 'Previous week' }))
    expect(screen.queryByText(/In -?[01] weeks/)).not.toBeInTheDocument()
    expect(screen.getByText('Next week')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Show this week/ }))
    expect(document.activeElement).toHaveAttribute('id', 'week-title')
    const thisWeek = screen.getByRole('button', { name: 'This week' })
    thisWeek.focus()
    fireEvent.click(thisWeek)
    expect(thisWeek).toHaveFocus()
    expect(thisWeek).toBeEnabled()
    expect(screen.getByText('Today')).toBeInTheDocument()
  })
})
