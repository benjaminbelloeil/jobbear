import { useMutation, useQueryClient } from '@tanstack/react-query'

import { api, ApiError } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { isDemo } from '../mode'
import { demoApi } from '../sample/demoApi'
import type {
  Application,
  ApplicationContact,
  ApplicationCreate,
  ApplicationUpdate,
  ApplicationLink,
  CalendarAnswer,
  Company,
  DueFollowUp,
  Email,
  EmailSyncResult,
  ReviewAddRequest,
  ReviewApplyRequest,
  StatusChangeRequest,
} from '../types'

/*
 * Every write the UI makes. Each hook sends one request and then tells TanStack Query which
 * cached data is now out of date ("invalidate"), so every page showing it refetches. Thanks
 * to the key hierarchy in api/queryKeys.ts, invalidating `applications.all` refreshes every
 * list, detail and timeline at once.
 *
 * Demo builds send nothing: the same call goes to sample/demoApi.ts, which changes its
 * in-memory data, and the same invalidations make the pages re-read it.
 */
function apiOrDemo<A, R>(
  fromApi: (args: A) => Promise<R>,
  fromDemo: (args: NoInfer<A>) => NoInfer<R>,
): (args: A) => Promise<R> {
  return isDemo() ? (args) => Promise.resolve().then(() => fromDemo(args)) : fromApi
}

/** POST /companies (409 if the name exists). */
export function useCreateCompany() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: apiOrDemo(
      (body: { name: string }) => api.post<Company>('/companies', body),
      (body) => demoApi.createCompany(body),
    ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.companies.all }),
  })
}

/** POST /applications. The new application starts in APPLIED with its first event. */
export function useCreateApplication() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: apiOrDemo(
      (body: ApplicationCreate) => api.post<Application>('/applications', body),
      (body) => demoApi.createApplication(body),
    ),
    onSuccess: (app: Application) => {
      // Seed the detail page we're about to open, so it shows without a loading state.
      queryClient.setQueryData(queryKeys.applications.detail(app.id), app)
      void queryClient.invalidateQueries({ queryKey: queryKeys.applications.lists() })
      // New total, new week count, new source row.
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.resumes.all })
    },
  })
}

/** PATCH /applications/{id}: details and notes. Never the status, so no event is written. */
export function useUpdateApplication(id: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: apiOrDemo(
      (changes: ApplicationUpdate) => api.patch<Application>(`/applications/${id}`, changes),
      (changes) => demoApi.updateApplication(id, changes),
    ),
    onSuccess: async (app: Application) => {
      queryClient.setQueryData(queryKeys.applications.detail(id), app)
      // A search of the old company's website would put its address back when it answers.
      await queryClient.cancelQueries({ queryKey: queryKeys.applications.contact(id) })
      // The job posting is one of the links.
      void queryClient.invalidateQueries({ queryKey: queryKeys.applications.links(id) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.applications.lists() })
      // Another company has another address to write to.
      void queryClient.invalidateQueries({ queryKey: queryKeys.applications.contact(id) })
      // The source or the date may have changed, and both feed the stats.
      // What is on the calendar follows from the next step.
      void queryClient.invalidateQueries({ queryKey: queryKeys.calendar.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.resumes.all })
    },
  })
}

/** POST /applications/{id}/followed-up: you wrote to the company, so the wait starts again. */
export function useFollowedUp(id: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: apiOrDemo(
      () => api.post<Application>(`/applications/${id}/followed-up`),
      () => demoApi.followedUp(id),
    ),
    onSuccess: async (app: Application) => {
      const detail = queryKeys.applications.detail(id)
      // A read that started before the save would put the old answer back over this one.
      await queryClient.cancelQueries({ queryKey: detail, exact: true })
      queryClient.setQueryData(detail, app)
      void queryClient.invalidateQueries({ queryKey: queryKeys.applications.lists() })
      void queryClient.invalidateQueries({ queryKey: queryKeys.calendar.all })
    },
  })
}

/** PATCH /applications/{id}/contact: keep the address you typed, for the whole company. */
export function useSaveContact(id: number) {
  const queryClient = useQueryClient()
  const companyOf = () =>
    queryClient.getQueryData<Application>(queryKeys.applications.detail(id))?.company_id
  return useMutation<ApplicationContact, Error, string, number | undefined>({
    mutationFn: apiOrDemo(
      (address: string) =>
        api.patch<ApplicationContact>(`/applications/${id}/contact`, { address }),
      (address: string) => demoApi.saveContact(id, address),
    ),
    onMutate: companyOf,
    onSuccess: async (saved, _address, savedFor) => {
      const contact = queryKeys.applications.contact(id)
      // A read that started before the save would put the old answer back.
      await queryClient.cancelQueries({ queryKey: contact })
      // The application may have moved to another company while this was being saved. Asked only
      // now, after the wait above, so nothing can change before the answer is used.
      const sameCompany = companyOf() === savedFor
      const before = queryClient.getQueryData<ApplicationContact>(contact)
      if (sameCompany) queryClient.setQueryData(contact, saved)
      if (before?.none_exists) {
        // There is somebody to write to after all, so the reminders are back.
        void queryClient.invalidateQueries({ queryKey: queryKeys.applications.lists() })
        void queryClient.invalidateQueries({ queryKey: queryKeys.calendar.all })
        void queryClient.invalidateQueries({ queryKey: queryKeys.followUps.all })
      }
      // The company's other applications ask again: each may have a better one in its emails.
      void queryClient.invalidateQueries({
        predicate: ({ queryKey }) =>
          queryKey[0] === contact[0] &&
          queryKey[3] === contact[3] &&
          (queryKey[2] !== id || !sameCompany),
      })
    },
  })
}

/**
 * POST or DELETE /applications/{id}/contact/none: this company has no address to write to, or does
 * after all. For the whole company, so its follow-up reminders stop, or come back.
 */
export function useNoContact({ id, company_id }: Application) {
  const queryClient = useQueryClient()
  const companyOf = () =>
    queryClient.getQueryData<Application>(queryKeys.applications.detail(id))?.company_id
  return useMutation<ApplicationContact, Error, boolean, number>({
    mutationFn: apiOrDemo(
      (none: boolean) =>
        none
          ? api.post<ApplicationContact>(`/applications/${id}/contact/none`)
          : api.delete<ApplicationContact>(`/applications/${id}/contact/none`),
      (none: boolean) => demoApi.setNoContact(id, none),
    ),
    // From the row on the page: the detail kept from an earlier visit may be out of date.
    onMutate: () => company_id,
    onSuccess: async (saved, none, savedFor) => {
      const contact = queryKeys.applications.contact(id)
      await queryClient.cancelQueries({ queryKey: contact })
      // As in useSaveContact: the application may have moved to another company meanwhile.
      const sameCompany = (companyOf() ?? savedFor) === savedFor
      if (sameCompany) queryClient.setQueryData(contact, saved)
      // Its next step may have been to follow up.
      void queryClient.invalidateQueries({
        queryKey: queryKeys.applications.all,
        predicate: ({ queryKey }) =>
          queryKey[2] !== id || queryKey[3] !== contact[3] || !sameCompany,
      })
      void queryClient.invalidateQueries({ queryKey: queryKeys.calendar.all })
      // On the follow-ups page the row stays, with its undo, until the next visit.
      await queryClient.cancelQueries({ queryKey: queryKeys.followUps.all })
      queryClient.setQueryData<DueFollowUp[]>(queryKeys.followUps.all, (rows) =>
        rows?.map((row) =>
          row.application.company_id === savedFor
            ? { ...row, contact: { ...row.contact, none_exists: none } }
            : row,
        ),
      )
      void queryClient.invalidateQueries({
        queryKey: queryKeys.followUps.all,
        refetchType: 'none',
      })
    },
  })
}

/**
 * DELETE /applications/{id}. Its history and links go with it; the emails about it stay, marked
 * as handled.
 */
export function useDeleteApplication(id: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: apiOrDemo(
      async () => {
        try {
          await api.delete(`/applications/${id}`)
        } catch (error) {
          // Already deleted in another tab: what the user asked for is done.
          if (!(error instanceof ApiError && error.status === 404)) throw error
        }
      },
      () => demoApi.deleteApplication(id),
    ),
    onSuccess: () => {
      // Its own page is still open for a moment. Reading it again now would show "not found"
      // on the way out, so it is only marked as out of date.
      void queryClient.invalidateQueries({
        queryKey: queryKeys.applications.detail(id),
        refetchType: 'none',
      })
      void queryClient.invalidateQueries({ queryKey: queryKeys.applications.lists() })
      void queryClient.invalidateQueries({ queryKey: queryKeys.calendar.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.resumes.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.emails.all })
    },
  })
}

/** POST /applications/{id}/links: keep a link of the user's own with the application. */
export function useAddLink(id: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: apiOrDemo(
      (body: { url: string; label: string | null }) =>
        api.post<ApplicationLink>(`/applications/${id}/links`, body),
      (body) => demoApi.addLink(id, body),
    ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.applications.links(id) }),
  })
}

/** DELETE /applications/{id}/links/{linkId}. */
export function useRemoveLink(id: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: apiOrDemo(
      async (linkId: number) => {
        await api.delete(`/applications/${id}/links/${linkId}`)
      },
      (linkId) => demoApi.removeLink(id, linkId),
    ),
    // Also when it was already gone: the list shows what is left.
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.applications.links(id) }),
  })
}

/** POST /applications/{id}/status. A transition the rules refuse comes back as 422. */
export function useChangeStatus(id: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: apiOrDemo(
      (body: StatusChangeRequest) => api.post<Application>(`/applications/${id}/status`, body),
      (body) => demoApi.changeStatus(id, body),
    ),
    onSuccess: (app: Application) => {
      queryClient.setQueryData(queryKeys.applications.detail(id), app)
      // Its timeline gained a row, the lists show the new status, the rates moved.
      void queryClient.invalidateQueries({ queryKey: queryKeys.applications.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.calendar.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.resumes.all })
    },
  })
}

/**
 * POST /applications/{id}/events/{eventId}/undo: take back the latest status change. It stays
 * "pending" until the history is read again, so the button can't be clicked for the old one.
 */
export function useUndoChange(id: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: apiOrDemo(
      (eventId: number) => api.post<Application>(`/applications/${id}/events/${eventId}/undo`),
      (eventId) => demoApi.undoChange(id, eventId),
    ),
    onSuccess: (app: Application) => {
      queryClient.setQueryData(queryKeys.applications.detail(id), app)
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.resumes.all })
      // Dates from the email that made the change turn into questions.
      void queryClient.invalidateQueries({ queryKey: queryKeys.calendar.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.emails.all })
    },
    // Also after an error: a 409 means the history here is out of date (another tab, the sync).
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.applications.all }),
  })
}

/**
 * POST /calendar/{id}/confirm or /dismiss: answer a question about a date, or take an event
 * off. It stays "pending" until the calendar is read again, so the old card never flashes back.
 */
export function useAnswerCalendar() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: apiOrDemo(
      (answer: CalendarAnswer) =>
        api.post<void>(
          `/calendar/${answer.id}/${answer.action}`,
          answer.action === 'confirm' ? answer.body : undefined,
        ),
      (answer) => demoApi.answerCalendar(answer),
    ),
    // Also after an error: a 404 means it was answered in another tab.
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.calendar.all }),
  })
}

/** Take an email out of the cached review queue right away (the card disappears at once). */
function removeFromQueue(queryClient: ReturnType<typeof useQueryClient>, emailId: number) {
  queryClient.setQueryData<Email[]>(queryKeys.emails.review(), (queue) =>
    queue?.filter((email) => email.id !== emailId),
  )
}

/** 409 = handled elsewhere already (another tab, the sync): the queue is stale, reload it. */
function refreshIfAlreadyReviewed(queryClient: ReturnType<typeof useQueryClient>, error: Error) {
  if (error instanceof ApiError && error.status === 409) {
    void queryClient.invalidateQueries({ queryKey: queryKeys.emails.all })
  }
}

/** POST /emails/{id}/apply: link it to an application and, optionally, change the status. */
export function useApplyEmail() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: apiOrDemo(
      ({ emailId, body }: { emailId: number; body: ReviewApplyRequest }) =>
        api.post<Email>(`/emails/${emailId}/apply`, body),
      ({ emailId, body }) => demoApi.applyEmail(emailId, body),
    ),
    onSuccess: (email: Email) => {
      removeFromQueue(queryClient, email.id)
      void queryClient.invalidateQueries({ queryKey: queryKeys.emails.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.applications.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.calendar.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.resumes.all })
    },
    onError: (error) => refreshIfAlreadyReviewed(queryClient, error),
  })
}

/** POST /emails/{id}/application: add the application an email is about (Inbox). */
export function useAddFromEmail() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: apiOrDemo(
      ({ emailId, body }: { emailId: number; body: ReviewAddRequest }) =>
        api.post<Email>(`/emails/${emailId}/application`, body),
      ({ emailId, body }) => demoApi.addFromEmail(emailId, body),
    ),
    onSuccess: (email: Email) => {
      removeFromQueue(queryClient, email.id)
      void queryClient.invalidateQueries({ queryKey: queryKeys.emails.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.companies.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.applications.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.calendar.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.resumes.all })
    },
    onError: (error) => refreshIfAlreadyReviewed(queryClient, error),
  })
}

/** POST /emails/{id}/dismiss: out of the queue, nothing else changes. */
export function useDismissEmail() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: apiOrDemo(
      (emailId: number) => api.post<Email>(`/emails/${emailId}/dismiss`),
      (emailId) => demoApi.dismissEmail(emailId),
    ),
    onSuccess: (email: Email) => {
      removeFromQueue(queryClient, email.id)
      void queryClient.invalidateQueries({ queryKey: queryKeys.emails.all })
    },
    onError: (error) => refreshIfAlreadyReviewed(queryClient, error),
  })
}

/**
 * POST /emails/sync: sync your own email now. 409 means another sync is running (the scheduler's, or
 * anyone's click); the page shows that as information, not as an error.
 */
export function useSyncEmails() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: apiOrDemo(
      () => api.post<EmailSyncResult>('/emails/sync'),
      () => demoApi.sync(),
    ),
    onSuccess: () => {
      // New emails can land in the queue and move applications along.
      void queryClient.invalidateQueries({ queryKey: queryKeys.emails.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.applications.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.resumes.all })
    },
  })
}
