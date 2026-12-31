import { type RefObject, useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

import SendingOff from '../components/billing/SendingOff'
import BearMark from '../components/BearMark'
import CompanyTile from '../components/CompanyTile'
import CopyPrompt from '../components/CopyPrompt'
import ConnectMailbox from '../components/email/ConnectMailbox'
import MailboxPicker from '../components/email/MailboxPicker'
import MissingAddress from '../components/email/MissingAddress'
import SentEmails from '../components/email/SentEmails'
import Stamp from '../components/email/Stamp'
import EmptyState from '../components/EmptyState'
import AutoTextarea from '../components/form/AutoTextarea'
import Icon from '../components/Icon'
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
import { useNoContact, useSaveContact } from '../hooks/useMutations'
import { useResumes } from '../hooks/useResumes'
import { findEmailPrompt } from '../lib/aiPrompts'
import { parseDay } from '../lib/calendar'
import { silence } from '../lib/dashboard'
import { type Draft, firstDraft, mentionResume } from '../lib/emailDraft'
import {
  chosenAccount,
  lastMailbox,
  LOOK_FOR_EARLIER,
  rememberMailbox,
  senderName,
} from '../lib/mailboxChoice'
import { errorMessage, hasStatus } from '../lib/apiErrors'
import { focusIfLost } from '../lib/focus'
import { emailIsOff } from '../lib/passes'
import { isDemo } from '../mode'
import { SAMPLE_TODAY } from '../sample/data'
import type { DueFollowUp, Resume, SentEmail } from '../types'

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
  /** You said the company has no address, so it isn't due anymore. */
  noEmail: boolean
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
    const noEmail = contact.none_exists ?? false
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
      noEmail,
      ready:
        !noEmail &&
        ADDRESS.test(draft.to) &&
        draft.subject.trim() !== '' &&
        draft.body.trim() !== '',
    }
  })
  const chosen = prepared.filter((email) => email.included && email.ready && !finished(email.id))
  const missing = prepared.filter(
    (email) => !email.draft.to && !email.noEmail && !finished(email.id),
  )
  // Names and resumes end up in the emails, so they have to be here first.
  const loading = followUps.isPending || mailbox.isPending || account.isPending || resumes.isPending

  // A question already open named the addresses of the companies from before, also of one that
  // turned out to have no email.
  const companies = followUps.rows
    .map(({ application: app, contact }) => `${app.company_id} ${contact.none_exists ?? false}`)
    .join()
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
  // Nothing to send and nothing to say: the bar would only cover the emails.
  const showBar = chosen.length > 0 || sending || Object.keys(progress).length > 0

  return (
    <>
      <Desk
        letters={loading ? 0 : chosen.length}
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

          {missing.length > 1 && (
            <section
              aria-label="Missing addresses"
              className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-panel bg-honey-50 p-4 ring-1 ring-honey/40 ring-inset sm:px-5"
            >
              <div className="min-w-0 grow basis-72">
                <p className="font-semibold">{missing.length} companies need an address</p>
                <p className="mt-0.5 max-w-[65ch] text-sm text-bark-700">
                  An AI that searches the web, like ChatGPT or Claude, can look for all of them at
                  once.
                </p>
              </div>
              <CopyPrompt
                prompt={findEmailPrompt(missing.map(({ row }) => row.application))}
                finds={`all ${missing.length} emails`}
              />
            </section>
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

          {from && showBar && (
            <div className="sticky bottom-20 z-10 rounded-panel bg-bark p-4 text-birch-50 shadow-[0_24px_48px_-20px_rgb(42_31_25/0.75)] ring-1 ring-birch/10 sm:px-6 lg:bottom-6">
              <div className={confirming ? '' : 'flex items-center justify-between gap-x-4'}>
                <p role="status" className="min-w-0 text-sm text-birch-300 empty:hidden">
                  {sending
                    ? 'Sending… Keep this page open.'
                    : [
                        sent > 0 && `${emails(sent)} sent.`,
                        unclear > 0 && `${emails(unclear)} without an answer.`,
                        failed > 0 && `${emails(failed)} not sent.`,
                        missing.length > 0 &&
                          `${missing.length} ${missing.length === 1 ? 'needs' : 'need'} an address from you.`,
                      ]
                        .filter(Boolean)
                        .join(' ') ||
                      (chosen.length > 0 && !confirming
                        ? `${emails(chosen.length)} ready, from ${from}.`
                        : '')}
                </p>
                {confirming ? (
                  <div role="group" aria-label="Confirm" className="mt-2">
                    <p className="font-medium">
                      Send {emails(chosen.length)} from {from}?
                    </p>
                    <ul className="mt-1.5 max-h-40 overflow-y-auto text-sm text-birch-300">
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
                        className="btn-honey aria-disabled:cursor-wait aria-disabled:opacity-70"
                      >
                        <Icon name="send" size={15} />
                        {sending ? 'Sending…' : `Yes, send ${emails(chosen.length)}`}
                      </button>
                      {!sending && (
                        <button
                          type="button"
                          onClick={() => setConfirming(false)}
                          className="btn-outline-light"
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
                    className="btn-honey ml-auto min-h-11 shrink-0 px-5"
                  >
                    <Icon name="send" size={15} />
                    Send {emails(chosen.length)}
                  </button>
                ) : (
                  <p className="min-w-0 text-sm text-birch-300">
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
            </div>
          )}
        </div>
      )}
      {!loading && (
        <Sent
          removable={!sending}
          onRemoved={({ application_id: id }) => {
            // It may be due again, and could be sent again. Not by a question already open.
            setConfirming(false)
            setProgress((old) => {
              const others = { ...old }
              delete others[id]
              return others
            })
          }}
        />
      )}
    </>
  )
}

/** The top of the page, with a stamped letter for every email that is ready, up to three. */
function Desk({ letters, description }: { letters: number; description: string }) {
  return (
    <header className="relative mb-6 flex items-center justify-between gap-6 overflow-hidden rounded-panel bg-bark px-5 py-6 text-birch-50 sm:px-8 sm:py-8">
      <div
        aria-hidden
        className="absolute inset-0 bg-[radial-gradient(70%_120%_at_100%_100%,rgb(233_168_37/0.2),transparent_70%)]"
      />
      <div className="relative min-w-0">
        <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Follow-ups</h1>
        <p className="mt-2 max-w-[48ch] wrap-anywhere text-birch-300">{description}</p>
      </div>
      <div aria-hidden className="relative hidden h-28 w-56 shrink-0 sm:block">
        {LETTERS.slice(0, letters).map((place) => (
          <span
            key={place}
            className={`absolute top-3 left-8 h-24 w-40 rounded-lg bg-birch-50 shadow-[0_14px_28px_-12px_rgb(0_0_0/0.7)] ${place}`}
          >
            <span className="absolute bottom-7 left-4 h-1.5 w-16 rounded-full bg-birch-300" />
            <span className="absolute bottom-4 left-4 h-1.5 w-10 rounded-full bg-birch-300" />
            <Stamp state="on" className="absolute! top-1 right-1 scale-75" />
          </span>
        ))}
        {letters === 0 && (
          <span className="absolute top-2 right-6 grid h-24 w-24 place-items-center rounded-full bg-birch-50">
            <BearMark size={64} mood="asleep" />
          </span>
        )}
      </div>
    </header>
  )
}
/** The one in front first. */
const LETTERS = [
  'z-30 rotate-3',
  'z-20 -translate-x-3 -rotate-6',
  'z-10 -translate-x-1 -rotate-[14deg]',
]

/** Everything sent from here before. Nothing until there is one. */
function Sent({
  removable,
  onRemoved,
}: {
  removable: boolean
  onRemoved: (email: SentEmail) => void
}) {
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
      <SentEmails emails={sent} removable={removable} onRemoved={onRemoved} />
    </Panel>
  )
}

/** One line of an email, as on an application's own page. */
const LINE = 'border-b border-birch-200 px-4 last:border-b-0'
const LINE_LABEL = 'w-16 shrink-0 text-sm text-bark-500'
const PLAIN =
  'w-full min-w-0 bg-transparent text-sm text-bark placeholder:text-bark-500 focus:outline-hidden'
const WARM =
  'transition duration-200 focus-within:bg-honey-50 focus-within:ring-1 focus-within:ring-honey-600 focus-within:ring-inset'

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
  const { application: app, contact } = row
  const to = useRef<HTMLInputElement>(null)
  const undo = useRef<HTMLButtonElement>(null)
  // Clearing an address to type another doesn't fold the email away.
  const addressed = Boolean(draft.to || contact.address)
  const stamp = progress?.state === 'sent' ? 'sent' : addressed && email.included ? 'on' : 'off'
  // Nothing sent there can arrive.
  const refused =
    saveContact.isError && saveContact.variables === draft.to && hasStatus(saveContact.error, 422)

  return (
    <article
      className="panel p-4 sm:p-5 lg:grid lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:gap-x-6"
      aria-labelledby={`${field}-title`}
    >
      <div className="flex items-start gap-3.5 lg:flex-col lg:pt-1">
        <CompanyTile name={company} />
        <div className="min-w-0 flex-1 lg:flex-none">
          <h2 id={`${field}-title`} className="text-lg leading-snug font-bold wrap-anywhere">
            <Link to={`/applications/${email.id}`} className="hover:underline">
              {company}
            </Link>
          </h2>
          <p className="text-sm wrap-anywhere text-bark-500">{app.position}</p>
          <p className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-honey-50 px-2.5 py-1 text-xs font-medium text-honey-800">
            <Icon name="hourglass" size={13} />
            <span className="inline-block first-letter:uppercase">
              {silence(app, isDemo() ? parseDay(SAMPLE_TODAY) : new Date())}
            </span>
          </p>
          {!email.noEmail && addressed && (
            <label className="mt-3 flex w-fit cursor-pointer items-center gap-2.5 py-1 text-sm font-medium">
              <input
                type="checkbox"
                aria-label={`Send the email to ${company}`}
                checked={email.included}
                disabled={locked}
                onChange={(event) =>
                  onChange({ included: event.target.checked, agreed: email.earlier })
                }
                className="checkbox mt-0 disabled:cursor-not-allowed disabled:opacity-50"
              />
              Send the email
            </label>
          )}
        </div>
        {!email.noEmail && <Stamp state={stamp} className="sm:hidden" />}
      </div>
      <div className="min-w-0">
        <Result progress={progress} canSend={canSend} />
        {email.noEmail ? (
          <NoEmail email={email} undo={undo} onBack={() => focusIfLost(() => to.current)} />
        ) : (
          <>
            {row.maybe_sent && progress?.state !== 'ask' && !locked && (
              <p className="mt-3 text-sm font-medium text-honey-800">
                An earlier try may have gone out. {LOOK_FOR_EARLIER} before you tick this.
              </p>
            )}
            {/* One sheet, like an email. Left out, it steps back. */}
            <div
              className={`relative mt-4 overflow-hidden rounded-control border transition duration-200 lg:mt-0 ${
                addressed || locked
                  ? 'border-birch-300 bg-white shadow-[0_18px_36px_-28px_rgb(42_31_25/0.55)]'
                  : 'border-dashed border-honey-600 bg-honey-50'
              } ${email.included ? '' : 'opacity-70'}`}
            >
              <Stamp state={stamp} className="absolute! top-3 right-4 z-10 max-sm:hidden" />
              <div className={`${addressed || locked ? `${WARM} pt-1` : 'py-4'} px-4 sm:pr-24`}>
                {!addressed && !locked && (
                  <p className="mb-3 font-display text-base font-semibold">
                    Where should this one go?
                  </p>
                )}
                <div className="flex items-baseline gap-3">
                  <label htmlFor={`${field}-to`} className={LINE_LABEL}>
                    To
                  </label>
                  <input
                    ref={to}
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
                      onChange({ to: event.target.value, companyId: app.company_id })
                    }
                    onBlur={() => {
                      // Kept for the company, so nobody is asked twice.
                      if (ADDRESS.test(draft.to) && draft.to !== contact.address)
                        saveContact.mutate(draft.to)
                    }}
                    className={
                      addressed || locked
                        ? `${PLAIN} py-3 font-medium`
                        : 'field min-w-0 flex-1 bg-white'
                    }
                  />
                </div>
                <p
                  id={`${field}-hint`}
                  role="status"
                  className={`-mt-1.5 pb-3 text-sm empty:hidden sm:pl-19 ${refused ? 'font-medium text-berry' : 'text-bark-500'}`}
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
                {!addressed && !locked && (
                  <div className="mt-3 sm:-mr-20 sm:pl-19">
                    <MissingAddress app={app} onNone={() => focusIfLost(() => undo.current)} />
                  </div>
                )}
              </div>

              {/* It unfolds once there is somebody to send it to. */}
              {addressed && (
                <>
                  <div className={`${LINE} ${WARM} flex items-baseline gap-3 pb-1 sm:pr-24`}>
                    {editing ? (
                      <label htmlFor={`${field}-subject`} className={LINE_LABEL}>
                        Subject
                      </label>
                    ) : (
                      <span className={LINE_LABEL}>Subject</span>
                    )}
                    {editing ? (
                      <input
                        id={`${field}-subject`}
                        maxLength={300}
                        disabled={locked}
                        value={draft.subject}
                        onChange={(event) => onChange({ subject: event.target.value })}
                        className={`${PLAIN} py-3 font-medium`}
                      />
                    ) : (
                      <p className="min-w-0 py-3 text-sm font-medium wrap-anywhere">
                        {draft.subject}
                      </p>
                    )}
                  </div>

                  {editing ? (
                    <div className={`${LINE} ${WARM}`}>
                      <label htmlFor={`${field}-body`} className="sr-only">
                        Message
                      </label>
                      <AutoTextarea
                        id={`${field}-body`}
                        minRows={6}
                        maxLength={5000}
                        disabled={locked}
                        value={draft.body}
                        onChange={(event) => onChange({ body: event.target.value })}
                        className={`${PLAIN} block py-4 leading-relaxed`}
                      />
                    </div>
                  ) : (
                    <p className="max-w-[75ch] px-4 py-4 text-sm leading-relaxed wrap-anywhere whitespace-pre-line text-bark-700">
                      {draft.body}
                    </p>
                  )}

                  {(email.usual || !locked) && (
                    <div
                      className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-birch-50 py-2 pr-2 pl-4 ${editing ? '' : 'border-t border-birch-200'}`}
                    >
                      {email.usual && (
                        <label className="flex min-w-0 items-center gap-2.5 py-1 text-sm">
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
                            className="checkbox mt-0"
                          />
                          <span className="wrap-anywhere">Attach {email.usual.file_name}</span>
                        </label>
                      )}
                      {!locked && (
                        <button
                          type="button"
                          aria-expanded={editing}
                          onClick={() => setEditing(!editing)}
                          className="btn-ghost ml-auto"
                        >
                          <Icon name={editing ? 'check' : 'pencil'} size={15} />
                          {editing ? 'Done' : 'Edit'}
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </article>
  )
}

/** Instead of the email, once you said there is no address. */
function NoEmail({
  email,
  undo,
  onBack,
}: {
  email: Prepared
  undo: RefObject<HTMLButtonElement | null>
  onBack: () => void
}) {
  const why = useId()
  const back = useNoContact(email.row.application)
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-control bg-birch px-4 py-3 lg:mt-0">
      <p id={why} className="min-w-0 grow basis-60 text-sm text-bark-700">
        No email at {email.company}, so JobBear won’t remind you to follow up there.
      </p>
      <button
        ref={undo}
        type="button"
        aria-describedby={why}
        aria-disabled={back.isPending || undefined}
        onClick={() => {
          if (back.isPending) return
          // Not mutate's own onSuccess: this is off the page by then. The error shows below.
          back.mutateAsync(false).then(onBack, () => undefined)
        }}
        className="btn-soft aria-disabled:cursor-wait aria-disabled:opacity-70"
      >
        <Icon name="undo" size={15} />
        {back.isPending ? 'Saving…' : 'Undo'}
      </button>
      <p role="alert" className="basis-full text-sm font-medium text-berry empty:hidden">
        {back.error ? errorMessage(back.error, 'That didn’t save. Try again.') : ''}
      </p>
    </div>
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
    <p role="status" className={`mt-3 text-sm font-medium empty:hidden lg:mt-0 lg:mb-3 ${tone}`}>
      {text}
    </p>
  )
}
