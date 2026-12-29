import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '../api/client'
import { normalizeFilters, queryKeys } from '../api/queryKeys'
import { demoApi } from '../sample/demoApi'
import type {
  Application,
  ApplicationContact,
  ApplicationEmail,
  ApplicationFilters,
  ApplicationPage,
  Company,
  ApplicationLink,
  StatusEvent,
} from '../types'
import { fromApiOrDemo } from './demoQuery'

/** GET /applications with filters, sort and page. */
export function useApplications(filters: ApplicationFilters) {
  const normalized = normalizeFilters(filters)
  return useQuery({
    queryKey: queryKeys.applications.list(normalized),
    ...fromApiOrDemo(
      (signal) => api.get<ApplicationPage>('/applications', { query: { ...normalized }, signal }),
      () => demoApi.applications(normalized),
    ),
    // Changing page or filter keeps showing the old rows until the new ones arrive, instead
    // of flashing the skeleton on every click.
    placeholderData: keepPreviousData,
    // A follow-up becomes due overnight, with nothing else changing: look again when the user
    // comes back to a tab left open.
    refetchOnWindowFocus: normalized.needs_you ?? false,
  })
}

/** GET /applications/{id}. Disabled until the id is a real number (e.g. a bad URL). */
export function useApplication(id: number) {
  return useQuery({
    queryKey: queryKeys.applications.detail(id),
    ...fromApiOrDemo(
      (signal) => api.get<Application>(`/applications/${id}`, { signal }),
      () => demoApi.application(id),
    ),
    enabled: Number.isInteger(id) && id > 0,
  })
}

/** GET /applications/{id}/events: the status history, oldest first. */
export function useApplicationEvents(id: number) {
  return useQuery({
    queryKey: queryKeys.applications.events(id),
    ...fromApiOrDemo(
      (signal) => api.get<StatusEvent[]>(`/applications/${id}/events`, { signal }),
      () => demoApi.events(id),
    ),
    enabled: Number.isInteger(id) && id > 0,
  })
}

/** GET /applications/{id}/emails: newest first, without their text. */
export function useApplicationEmails(id: number) {
  return useQuery({
    queryKey: queryKeys.applications.emails(id),
    ...fromApiOrDemo(
      (signal) => api.get<ApplicationEmail[]>(`/applications/${id}/emails`, { signal }),
      () => demoApi.applicationEmails(id),
    ),
    enabled: Number.isInteger(id) && id > 0,
  })
}

/** GET /applications/{id}/links: the posting, the user's own links and its emails'. */
export function useApplicationLinks(id: number) {
  return useQuery({
    queryKey: queryKeys.applications.links(id),
    ...fromApiOrDemo(
      (signal) => api.get<ApplicationLink[]>(`/applications/${id}/links`, { signal }),
      () => demoApi.links(id),
    ),
    enabled: Number.isInteger(id) && id > 0,
  })
}

/**
 * GET /applications/{id}/contact: the address to write to. When none is known, the company's
 * website is searched right after (POST .../search, some seconds) and its answer takes over.
 */
export function useApplicationContact(id: number) {
  const queryClient = useQueryClient()
  const contact = useQuery({
    queryKey: queryKeys.applications.contact(id),
    ...fromApiOrDemo(
      (signal) => api.get<ApplicationContact>(`/applications/${id}/contact`, { signal }),
      () => demoApi.contact(id),
    ),
  })
  const search = useQuery({
    queryKey: [...queryKeys.applications.contact(id), 'search'],
    queryFn: async ({ signal }) => {
      const found = await api.post<ApplicationContact>(
        `/applications/${id}/contact/search`,
        undefined,
        { signal },
      )
      queryClient.setQueryData(queryKeys.applications.contact(id), found)
      return found
    },
    enabled: contact.data?.can_search === true,
    retry: false,
  })
  return {
    data: contact.data,
    isPending: contact.isPending,
    isSearching: search.isFetching,
    isError: contact.isError || (contact.data?.can_search === true && search.isError),
  }
}

/** GET /companies, for the company filter and the new-application form. */
export function useCompanies() {
  return useQuery({
    queryKey: queryKeys.companies.all,
    // Companies change rarely; don't refetch them on every page visit. (Before the spread, so
    // the demo's "never stale" still wins there.)
    staleTime: 5 * 60_000,
    ...fromApiOrDemo(
      (signal) => api.get<Company[]>('/companies', { signal }),
      () => demoApi.companies(),
    ),
  })
}
