import { useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

import SendingOff from '../components/billing/SendingOff'
import ConnectMailbox from '../components/email/ConnectMailbox'
import MailboxPicker from '../components/email/MailboxPicker'
import SentEmails from '../components/email/SentEmails'
import EmptyState from '../components/EmptyState'
import AutoTextarea from '../components/form/AutoTextarea'
import Icon from '../components/Icon'
import PageHeader from '../components/PageHeader'
import Panel from '../components/Panel'
import Skeleton from '../components/Skeleton'
import ErrorPanel from '../components/states/ErrorPanel'
import { useAccount } from '../hooks/useAccount'
import { useBilling } from '../hooks/useBilling'
import {
  type SendOutcome,
  useFollowUps,
  useMailbox,
  useSendEmail,
  useSentEmails,
} from '../hooks/useMailbox'
import { useSaveContact } from '../hooks/useMutations'
import { useResumes } from '../hooks/useResumes'
import { type Draft, firstDraft, mentionResume } from '../lib/emailDraft'
import {
  chosenAccount,
  lastMailbox,
  LOOK_FOR_EARLIER,
  rememberMailbox,
  senderName,
} from '../lib/mailboxChoice'
import { errorMessage, hasStatus } from '../lib/apiErrors'
import { emailIsOff } from '../lib/passes'
import type { DueFollowUp, Resume } from '../types'

/** What the user changed on one email. The rest is JobBear's own draft. */
interface Changes extends Partial<Draft> {
  included?: boolean
  withResume?: boolean
  /** The earlier email the API asked about, and the one the list named at that time. */
  asked?: { emailId: number; instead: number | null }
  /** The earlier email you had been told about when you ticked this one. */
  agreed?: number | null
  /** The company the address was typed for. */
  companyId?: number
}

interface Prepared {
  row: DueFollowUp
  id: number
  company: string
  draft: Draft
  resume: Resume | undefined
  /** The resume that would go with it, also while it is turned off. */
  usual: Resume | undefined
  included: boolean
  /** An email to them that went out, or may have, to say yes to first. */
  earlier: number | null
  /** The user wrote in the message. */
  edited: boolean
  /** Has everything it needs. */
  ready: boolean
}

type Progress = SendOutcome | { state: 'sending' }

// The browser's own rule for type="email", plus a dot in the domain.
const ADDRESS = /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>.]+$/
const emails = (count: number) => `${count} ${count === 1 ? 'email' : 'emails'}`

const SOURCES = {
  EMAIL: 'From their emails to you',
  SAVED: 'The address you used before',
  POSTING: 'From the job description',
  WEBSITE: 'From their website',
}

/** Every follow-up that is due, already written. You look, confirm once, and they go out. */
export default function FollowUps() {
  const mailbox = useMailbox()
  const followUps = useFollowUps()
  const account = useAccount()
  const resumes = useResumes()
  const send = useSendEmail()
  const [changes, setChanges] = useState<Record<number, Changes>>({})
  const [progress, setProgress] = useState<Record<number, Progress>>({})
  const [confirming, setConfirming] = useState(false)
  const [sending, setSending] = useState(false)
  const running = useRef(false)

  const billing = useBilling().data
  const locked = emailIsOff(billing) ? billing : undefined
  const accounts = locked ? [] : (mailbox.data?.mailboxes ?? [])
  const [box, setBox] = useState(lastMailbox)
  const sender = chosenAccount(accounts, box) ?? accounts[0]
  const from = sender && senderName(sender)
  const finished = (id: number) =>
    ['sent', 'earlier', 'maybe', 'not_due'].includes(progress[id]?.state ?? '')

  const prepared = followUps.rows.map((row): Prepared => {
    const { application: app, contact } = row
    const mine = changes[app.id] ?? {}
    const typedTo = mine.companyId === app.company_id ? mine.to : undefined
    const versions = resumes.data ?? []
    const usual =
      versions.find((version) => version.id === app.resume_id) ??
      versions.find((version) => version.is_default)
    const resume = mine.withResume === false ? undefined : usual
    const first = firstDraft(app, account.data?.name ?? null, Boolean(resume))
    const draft = {
      to: (typedTo ?? contact.address ?? '').trim(),
      subject: mine.subject ?? first.subject,
      body: mine.body ?? first.body,
    }
    // The API's question is the latest word, until the list has been read again and says otherwise.
    const earlier =
      mine.asked && mine.asked.instead === row.maybe_sent ? mine.asked.emailId : row.maybe_sent
    return {
      row,
      id: app.id,
      company: app.company?.name ?? 'Unknown company',
      draft,
      resume,
      usual,
      edited: mine.body !== undefined,
      // One that may be in your Sent folder already is not sent again unless you say so.
      // A yes to one from before doesn't count for a newer one.
      included: mine.included !== false && (earlier === null || mine.agreed === earlier),
      earlier,
      ready: ADDRESS.test(draft.to) && draft.subject.trim() !== '' && draft.body.trim() !== '',
    }
  })
  const chosen = prepared.filter((email) => email.included && email.ready && !finished(email.id))
  const missing = prepared.filter((email) => !email.draft.to && !finished(email.id)).length
  // Names and resumes end up in the emails, so they have to be here first.
  const loading = followUps.isPending || mailbox.isPending || account.isPending || resumes.isPending

  // A question already open named the addresses of the companies from before.
  const companies = followUps.rows.map(({ application: app }) => app.company_id).join()
  const [askedAbout, setAskedAbout] = useState(companies)
  if (askedAbout !== companies) {
    setAskedAbout(companies)
    setConfirming(false)
  }

  const change = (id: number, values: Changes) => {
    setChanges((old) => ({ ...old, [id]: { ...old[id], ...values } }))
    setConfirming(false)
  }

  const sendAll = async () => {
    // A ref, not the state: two quick clicks both see the state from before.
    if (running.current) return
    running.current = true
    setSending(true)
    for (const email of chosen) {
      setProgress((old) => ({ ...old, [email.id]: { state: 'sending' } }))
      const outcome = await send(email.id, email.draft, {
        resumeId: email.resume?.id ?? null,
        followUp: true,
        afterEmail: email.earlier,
        mailbox: sender,
      })
      setProgress((old) => ({ ...old, [email.id]: outcome }))
      if (outcome.state === 'ask') {
        change(email.id, {
          asked: { emailId: outcome.emailId, instead: email.row.maybe_sent },
        })
      }
      if ('stop' in outcome && outcome.stop) break
    }
    running.current = false
    setSending(false)
    setConfirming(false)
  }

  const sent = Object.values(progress).filter(({ state }) => state === 'sent').length
  const unclear = Object.values(progress).filter(({ state }) => state === 'unclear').length
  const maybe = Object.values(progress).some(({ state }) => state === 'maybe')
  const failed = Object.values(progress).filter(({ state }) => state === 'failed').length

  return (
    <>
      <PageHeader
        title="Follow-ups"
        description={
          from
            ? `Written for you, sent from ${from}. Nothing goes out until you confirm.`
            : 'Written for you. Nothing goes out until you confirm.'
        }
      />
      {followUps.error || resumes.error || account.error || mailbox.error ? (
        <ErrorPanel
          error={followUps.error ?? resumes.error ?? account.error ?? mailbox.error}
          what="your follow-ups"
          onRetry={() => {
            void followUps.refetch()
            void resumes.refetch()
            void account.refetch()
            void mailbox.refetch()
          }}
        />
      ) : loading ? (
        <div className="space-y-4" aria-busy="true" aria-label="Loading your follow-ups">
          <Skeleton className="h-28 rounded-panel" />
          <Skeleton className="h-28 rounded-panel" />
        </div>
      ) : prepared.length === 0 ? (
        <EmptyState
          title="Nobody to follow up with today"
          action={
            <Link to="/dashboard" className="btn-soft">
              Back to the dashboard
            </Link>
          }
        >
          When a company hasn’t answered for a while, the email to them shows up here.
        </EmptyState>
      ) : (
        <div className="space-y-6">
          {!from && (
            <Panel
              title={locked ? 'Send all of these from here' : 'Choose where to send from'}
              icon="mail"
            >
              {mailbox.data?.providers.length ? (
                locked ? (
                  <SendingOff billing={locked} />
                ) : (
                  <ConnectMailbox providers={mailbox.data.providers} />
                )
              ) : (
                <p className="max-w-[65ch] text-sm text-bark-700">
                  This JobBear can’t send email yet. Open an application below to write from your
                  own mailbox instead.
                </p>
              )}
            </Panel>
          )}

          {accounts.length > 1 && (
            <MailboxPicker
              accounts={accounts}
              account={sender}
              disabled={sending}
              onPick={(choice) => {
                rememberMailbox(choice)
                setBox(choice)
                setConfirming(false)
              }}
            />
          )}

          <ul className="space-y-4">
            {prepared.map((email) => (
              <li key={email.id}>
                <EmailCard
                  email={email}
                  progress={progress[email.id]}
                  locked={sending || finished(email.id)}
                  canSend={Boolean(from)}
                  onChange={(values) => change(email.id, values)}
                />
              </li>
            ))}
          </ul>

          {from && (
            <div className="sticky bottom-20 z-10 panel p-4 shadow-lg ring-1 ring-birch-300 sm:p-5 lg:bottom-6">
              <p role="status" className="mb-2 text-sm text-bark-700 empty:hidden">
                {sending
                  ? 'Sending… Keep this page open.'
                  : [
                      sent > 0 && `${emails(sent)} sent.`,
                      unclear > 0 && `${emails(unclear)} without an answer.`,
                      failed > 0 && `${emails(failed)} not sent.`,
                      missing > 0 &&
                        `${missing} ${missing === 1 ? 'needs' : 'need'} an address from you.`,
                    ]
                      .filter(Boolean)
                      .join(' ')}
              </p>
              {confirming ? (
                <div role="group" aria-label="Confirm" className="mt-2">
                  <p className="font-medium">
                    Send {emails(chosen.length)} from {from}?
                  </p>
                  <ul className="mt-1.5 max-h-40 overflow-y-auto text-sm text-bark-700">
                    {chosen.map((email) => (
                      <li key={email.id} className="wrap-anywhere">
                        {email.company}: {email.draft.to}
                        {email.resume ? `, with ${email.resume.file_name}` : ', without a resume'}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      autoFocus
                      aria-disabled={sending || undefined}
                      onClick={() => void sendAll()}
                      className="btn-primary aria-disabled:cursor-wait aria-disabled:opacity-70"
                    >
                      <Icon name="send" size={15} />
                      {sending ? 'Sending…' : `Yes, send ${emails(chosen.length)}`}
                    </button>
                    {!sending && (
                      <button
                        type="button"
                        onClick={() => setConfirming(false)}
                        className="btn-soft"
                      >
                        Go back
                      </button>
                    )}
                  </div>
                </div>
              ) : chosen.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setConfirming(true)}
                  className="btn-primary mt-2"
                >
                  <Icon name="send" size={15} />
                  Send {emails(chosen.length)}
                </button>
              ) : (
                <p className="mt-1 text-sm text-bark-500">
                  {prepared.every((email) => finished(email.id))
                    ? maybe
                      ? `That was all of them. The ones without an answer stay due. ${LOOK_FOR_EARLIER}.`
                      : sent > 0
                        ? 'That was all of them. Their next reminders count from today.'
                        : 'That was all of them.'
                    : 'No email is ready to send.'}
                </p>
              )}
            </div>
          )}
        </div>
      )}
      {!loading && <Sent />}
    </>
  )
}

/** Everything sent from here before. Nothing until there is one. */
function Sent() {
  const sent = useSentEmails().data ?? []
  // "See all" on the dashboard leads here, below the ones that are due.
  const wanted = useLocation().hash === '#sent' && sent.length > 0
  useEffect(() => {
    if (!wanted) return
    // After the emails above have their height. Not smooth: it would stop where the page grew.
    const frame = requestAnimationFrame(() =>
      document.getElementById('sent')?.scrollIntoView?.({ behavior: 'instant' }),
    )
    return () => cancelAnimationFrame(frame)
  }, [wanted])
  if (sent.length === 0) return null
  const answered = sent.filter(({ reply }) => reply).length
  return (
    <Panel
      id="sent"
      title="Emails you sent"
      icon="send"
      description={`${answered} of ${sent.length} answered. JobBear sees a reply once your mailbox forwards it here.`}
      className="mt-8"
    >
      <SentEmails emails={sent} />
    </Panel>
  )
}

function EmailCard({
  email,
  progress,
  locked,
  canSend,
  onChange,
}: {
  email: Prepared
  progress: Progress | undefined
  locked: boolean
  canSend: boolean
  onChange: (values: Changes) => void
}) {
  const field = useId()
  const [editing, setEditing] = useState(false)
  const saveContact = useSaveContact(email.id)
  const { row, draft, company } = email
  const { contact } = row
  // Nothing sent there can arrive.
  const refused =
    saveContact.isError && saveContact.variables === draft.to && hasStatus(saveContact.error, 422)

  return (
    <article className="panel p-4 sm:p-5" aria-labelledby={`${field}-title`}>
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          aria-label={`Send the email to ${company}`}
          checked={email.included}
          disabled={locked}
          onChange={(event) => onChange({ included: event.target.checked, agreed: email.earlier })}
          className="mt-1 h-5 w-5 shrink-0 accent-bark"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4">
            <h2 id={`${field}-title`} className="min-w-0 text-base font-semibold wrap-anywhere">
              <Link to={`/applications/${email.id}`} className="hover:underline">
                {company}
              </Link>
            </h2>
            <Result progress={progress} canSend={canSend} />
          </div>
          <p className="text-sm wrap-anywhere text-bark-500">{row.application.position}</p>

          <label htmlFor={`${field}-to`} className="mt-3 block label">
            To
          </label>
          <input
            id={`${field}-to`}
            type="email"
            autoComplete="off"
            maxLength={320}
            disabled={locked}
            value={draft.to}
            placeholder="name@company.com"
            aria-invalid={refused || undefined}
            aria-describedby={`${field}-hint`}
            onChange={(event) =>
              onChange({ to: event.target.value, companyId: row.application.company_id })
            }
            onBlur={() => {
              // Kept for the company, so nobody is asked twice.
              if (ADDRESS.test(draft.to) && draft.to !== contact.address)
                saveContact.mutate(draft.to)
            }}
            className="mt-1.5 field"
          />
          <p
            id={`${field}-hint`}
            role="status"
            className={`mt-1.5 text-sm empty:hidden ${refused ? 'font-medium text-berry' : 'text-bark-500'}`}
          >
            {refused ? (
              errorMessage(saveContact.error, 'That address can’t receive email.')
            ) : !draft.to ? (
              ''
            ) : !ADDRESS.test(draft.to) ? (
              'That isn’t a complete address yet.'
            ) : draft.to === contact.address && contact.source ? (
              <>
                {SOURCES[contact.source]}.{' '}
                {contact.page && (
                  <a
                    href={contact.page}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-2 hover:text-bark"
                  >
                    See the page
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                )}
              </>
            ) : (
              ''
            )}
          </p>
          {row.maybe_sent && progress?.state !== 'ask' && !locked && (
            <p className="mt-1.5 text-sm font-medium text-honey-800">
              An earlier try may have gone out. {LOOK_FOR_EARLIER} before you tick this.
            </p>
          )}

          {editing ? (
            <>
              <label htmlFor={`${field}-subject`} className="mt-3 block label">
                Subject
              </label>
              <input
                id={`${field}-subject`}
                maxLength={300}
                disabled={locked}
                value={draft.subject}
                onChange={(event) => onChange({ subject: event.target.value })}
                className="mt-1.5 field"
              />
              <label htmlFor={`${field}-body`} className="mt-3 block label">
                Message
              </label>
              <AutoTextarea
                id={`${field}-body`}
                minRows={6}
                maxLength={5000}
                disabled={locked}
                value={draft.body}
                onChange={(event) => onChange({ body: event.target.value })}
                className="mt-1.5 field"
              />
            </>
          ) : (
            <div className="mt-3 rounded-control bg-birch p-3 text-sm text-bark-700">
              <p className="font-medium wrap-anywhere text-bark">{draft.subject}</p>
              <p className="mt-1.5 wrap-anywhere whitespace-pre-line">{draft.body}</p>
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            {email.usual && (
              <label className="flex min-w-0 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={Boolean(email.resume)}
                  disabled={locked}
                  onChange={(event) =>
                    onChange({
                      withResume: event.target.checked,
                      // Their own text keeps up with what is attached.
                      ...(email.edited && {
                        body: mentionResume(draft.body, event.target.checked),
                      }),
                    })
                  }
                  className="h-4 w-4 shrink-0 accent-bark"
                />
                <span className="wrap-anywhere">Attach {email.usual.file_name}</span>
              </label>
            )}
            {!locked && (
              <button
                type="button"
                aria-expanded={editing}
                onClick={() => setEditing(!editing)}
                className="btn-ghost"
              >
                <Icon name={editing ? 'check' : 'pencil'} size={15} />
                {editing ? 'Done' : 'Edit'}
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  )
}

/** How sending it went, in words and a colour. */
function resultOf(progress: Progress | undefined, canSend: boolean): [string, string] {
  switch (progress?.state) {
    case undefined:
      return ['', '']
    case 'sending':
      return ['Sending…', 'text-bark-500']
    case 'sent':
      return ['Sent', 'text-pine-700']
    case 'earlier':
      return ['An earlier version already went out. This one didn’t.', 'text-honey-800']
    case 'maybe':
      return [progress.message, 'text-honey-800']
    case 'not_due':
      return ['Not sent: no longer due.', 'text-bark-500']
    case 'ask':
      return [`${progress.message} Tick it to send it.`, 'text-honey-800']
    case 'unclear':
      return [canSend ? progress.message : progress.givenUp, 'text-honey-800']
    case 'failed':
      return [progress.message, 'text-berry']
  }
}

function Result({ progress, canSend }: { progress: Progress | undefined; canSend: boolean }) {
  const [text, tone] = resultOf(progress, canSend)
  return (
    <p role="status" className={`text-sm font-medium ${tone}`}>
      {text}
    </p>
  )
}
