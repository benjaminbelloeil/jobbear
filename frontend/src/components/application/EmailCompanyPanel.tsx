import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { useAccount } from '../../hooks/useAccount'
import { useApplicationContact } from '../../hooks/useApplications'
import { useBilling } from '../../hooks/useBilling'
import { useCopy } from '../../hooks/useCopy'
import { type SendOutcome, useMailbox, useSendEmail } from '../../hooks/useMailbox'
import { useFollowedUp, useNoContact, useSaveContact } from '../../hooks/useMutations'
import { useDownloadResume, useResumes } from '../../hooks/useResumes'
import { errorMessage, hasStatus } from '../../lib/apiErrors'
import {
  firstDraft,
  gmailLink,
  mailAppLink,
  mentionResume,
  outlookLink,
} from '../../lib/emailDraft'
import {
  chosenAccount,
  lastMailbox,
  type MailboxChoice,
  MAILBOXES,
  rememberMailbox,
  senderName,
  usesPassword,
} from '../../lib/mailboxChoice'
import { focusIfLost } from '../../lib/focus'
import { emailIsOff } from '../../lib/passes'
import type { Application } from '../../types'
import AutoTextarea from '../form/AutoTextarea'
import SendingOff from '../billing/SendingOff'
import ConnectMailbox from '../email/ConnectMailbox'
import MailboxPicker from '../email/MailboxPicker'
import MissingAddress from '../email/MissingAddress'
import SentReceipt, { type Sent } from '../email/SentReceipt'
import Stamp from '../email/Stamp'
import Select from '../form/Select'
import Icon from '../Icon'

/** Where "Write email" links go: the application page with this panel already open. */
const WRITE = '#write'
/** Longer drafts make links that some mail apps cut off. */
const MAX_MESSAGE = 1500

const FOUND_IN = {
  EMAIL: 'From the emails about this application. Check it before you send.',
  SAVED: 'The address you used for this company before.',
  POSTING: 'From the job description. Check it before you send.',
  WEBSITE: 'From the company’s website. Check it before you send.',
}

/** A line of the email: no box of its own, it warms up while you type in it. */
const ROW =
  'border-b border-birch-200 px-4 transition duration-200 focus-within:bg-honey-50 focus-within:ring-1 focus-within:ring-honey-600 focus-within:ring-inset last:border-b-0'
const ROW_LABEL = 'w-16 shrink-0 text-sm text-bark-500'
const PLAIN =
  'w-full min-w-0 bg-transparent text-sm text-bark placeholder:text-bark-500 focus:outline-hidden'

/** Everything by email with the company: write to them from your own mailbox, and what was said. */
export default function EmailCompanyPanel({
  app,
  wrote = false,
  children,
}: {
  app: Application
  /** You sent them an email from here before. */
  wrote?: boolean
  /** The emails so far, under the button to write the next one. */
  children?: ReactNode
}) {
  const title = useId()
  const asked = useLocation().hash === WRITE
  const [writing, setWriting] = useState(asked)
  // Also when the address changes to #write later, such as with the Back button.
  const [wasAsked, setWasAsked] = useState(asked)
  if (asked !== wasAsked) {
    setWasAsked(asked)
    if (asked) setWriting(true)
  }
  const contact = useApplicationContact(app.id).data
  const backAgain = useNoContact(app)
  const noEmail = contact?.none_exists ?? false
  const missing = contact !== undefined && !contact.address && !noEmail
  const panel = useRef<HTMLDivElement>(null)
  const writeButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (asked) panel.current?.scrollIntoView?.({ block: 'start', behavior: 'instant' })
  }, [asked])
  const close = () => {
    setWriting(false)
    requestAnimationFrame(() => writeButton.current?.focus())
  }

  const name = app.company?.name ?? 'the company'

  return (
    <div ref={panel} className="scroll-mt-24">
      <section aria-labelledby={title} className="panel p-5 sm:p-6">
        {/* The front of an envelope: who it is to, and a stamp that is postmarked once you wrote. */}
        <div className="mb-5 flex items-start justify-between gap-8 sm:gap-14">
          <div className="min-w-0">
            <h2 id={title} className="text-lg font-bold tracking-tight wrap-anywhere">
              {writing ? `Email ${name}` : `Emails with ${name}`}
            </h2>
            {!writing && (
              <>
                <p className="mt-0.5 max-w-[52ch] text-sm text-bark-500">
                  {noEmail
                    ? 'You said they have no email, so JobBear doesn’t remind you to follow up.'
                    : missing
                      ? 'JobBear doesn’t know their address yet.'
                      : 'Sent from your own mailbox, so replies come to you.'}
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-2">
                  <button
                    ref={writeButton}
                    type="button"
                    onClick={() => setWriting(true)}
                    className={noEmail ? 'btn-soft' : 'btn-primary'}
                  >
                    <Icon name="pencil" size={15} />
                    Write email
                  </button>
                  <Link to="/follow-ups" className="group btn-ghost max-sm:-ml-4">
                    All follow-ups
                    <Icon
                      name="arrowRight"
                      size={14}
                      className="transition-transform duration-200 ease-arrive group-hover:translate-x-0.5"
                    />
                  </Link>
                </div>
              </>
            )}
          </div>
          {writing ? (
            <button type="button" onClick={close} aria-label="Close" className="btn-ghost">
              <Icon name="x" size={18} />
            </button>
          ) : (
            <Stamp
              state={wrote ? 'sent' : noEmail ? 'off' : 'on'}
              className="max-sm:origin-top-right max-sm:scale-75 sm:mr-1"
            />
          )}
        </div>
        {writing ? (
          <Compose app={app} onClose={close} />
        ) : missing ? (
          <MissingAddress app={app} onNone={() => focusIfLost(() => writeButton.current)} />
        ) : (
          noEmail && (
            <>
              <button
                type="button"
                aria-disabled={backAgain.isPending || undefined}
                onClick={() => {
                  if (backAgain.isPending) return
                  backAgain.mutate(false, {
                    onSuccess: () => focusIfLost(() => writeButton.current),
                  })
                }}
                className="btn-soft aria-disabled:cursor-wait aria-disabled:opacity-70"
              >
                <Icon name="undo" size={15} />
                {backAgain.isPending ? 'Saving…' : 'Remind me again'}
              </button>
              <p role="alert" className="mt-2 text-sm font-medium text-berry empty:hidden">
                {backAgain.error
                  ? errorMessage(backAgain.error, 'That didn’t save. Try again.')
                  : ''}
              </p>
            </>
          )
        )}
        {children && <div className="mt-5 empty:hidden">{children}</div>}
      </section>
    </div>
  )
}

function Compose({ app, onClose }: { app: Application; onClose: () => void }) {
  const id = useId()
  const contact = useApplicationContact(app.id)
  const account = useAccount()
  const followedUp = useFollowedUp(app.id)
  const saveContact = useSaveContact(app.id)
  const { copied, copy } = useCopy()
  // Only what the user changed: the address and their name may arrive after the form is shown.
  const [typed, setTyped] = useState<{ to?: string; subject?: string; body?: string }>({})
  // Opened in a mailbox, or copied to paste into one: the user may have sent it.
  const [opened, setOpened] = useState(false)

  const resumes = useResumes()
  const download = useDownloadResume()
  const versions = resumes.data ?? []
  // The one that went with the application; without a record of it, the user's default.
  const [picked, setPicked] = useState<string>()
  const usual =
    versions.find((version) => version.id === app.resume_id) ??
    versions.find((version) => version.is_default)
  const resume =
    picked === undefined ? usual : versions.find((version) => String(version.id) === picked)
  // An edited message is kept, but what it says about a resume follows the one going with it:
  // picked by the user, or by JobBear once the list has loaded.
  const attached = Boolean(resume)
  const [wasAttached, setWasAttached] = useState(attached)
  if (attached !== wasAttached) {
    setWasAttached(attached)
    setTyped((now) =>
      now.body === undefined ? now : { ...now, body: mentionResume(now.body, attached) },
    )
  }
  const to = useRef<HTMLInputElement>(null)
  // Read after a save, when the text may have changed since the click.
  const edited = useRef(false)
  const mailbox = useMailbox().data
  const billing = useBilling().data
  const locked = emailIsOff(billing) ? billing : undefined
  // Only connected mailboxes are sent from here. The others open a ready draft.
  const accounts = locked ? [] : (mailbox?.mailboxes ?? [])
  const [chosen, setChosen] = useState(lastMailbox)
  const sender = chosen ? chosenAccount(accounts, chosen) : accounts[0]
  const box = chosen?.box ?? sender?.provider
  const from = sender && senderName(sender)
  const offered = locked ? [] : (mailbox?.providers ?? [])
  // Yahoo's own page can't open a draft, so without sending it is the same as Other.
  const others = MAILBOXES.filter(
    (id) =>
      !accounts.some(({ provider }) => provider === id) &&
      (id !== 'yahoo' || offered.includes(id) || box === id),
  )
  const send = useSendEmail()
  const [confirming, setConfirming] = useState(false)
  const [sending, setSending] = useState(false)
  const [outcome, setOutcome] = useState<SendOutcome>()
  // As it went out: the form can change while the mailbox answers.
  const [went, setWent] = useState<Sent>({ to: '', subject: '' })
  // What the user has to know about an earlier email. Stays until one surely goes out.
  const [warning, setWarning] = useState<{ message: string; emailId: number }>()
  // The typed address that was last sent to be kept, so leaving the field and sending save it once.
  const [kept, setKept] = useState<string>()
  // An address typed for one company is not another's. The message can stay,
  // but a question already open was about the old one.
  const [companyId, setCompanyId] = useState(app.company_id)
  if (companyId !== app.company_id) {
    setCompanyId(app.company_id)
    setTyped((now) => ({ ...now, to: undefined }))
    setKept(undefined)
    setConfirming(false)
  }
  const sendNow = async () => {
    if (sending) return
    setSending(true)
    setWent({
      to: draft.to,
      subject: draft.subject,
      from: from && box ? { box, address: from } : undefined,
      resume: resume?.file_name,
    })
    keepAddress()
    const result = await send(app.id, draft, {
      resumeId: resume?.id ?? null,
      followUp: false,
      afterEmail: warning?.emailId ?? null,
      mailbox: sender,
    })
    setOutcome(result)
    if (result.state === 'sent') setWarning(undefined)
    if (result.state === 'ask' || result.state === 'maybe') setWarning(result)
    setSending(false)
    setConfirming(false)
  }
  const pick = (choice: MailboxChoice) => {
    rememberMailbox(choice)
    setChosen(choice)
    setConfirming(false)
    // A draft opened in the mailbox from before says nothing about this one.
    if (choice.box !== box) setOpened(false)
  }
  const keepAddress = () => {
    // Kept for the company, so the next email there doesn't ask again. The server also checks that
    // its domain takes email, so a typo shows before anything is sent.
    if (!draft.to || draft.to === found || draft.to === kept || !to.current?.validity.valid) return
    setKept(draft.to)
    saveContact.mutate(draft.to)
  }
  const written = () => {
    setOpened(true)
    keepAddress()
  }
  const openMailbox = () => {
    written()
    if (resume) download.mutate(resume)
  }

  const found = contact.data?.address
  const first = firstDraft(app, account.data?.name ?? null, attached)
  const draft = {
    to: (typed.to ?? found ?? '').trim(),
    subject: typed.subject ?? first.subject,
    body: typed.body ?? first.body,
  }
  // Where a sent email changes something: a reminder starts again, or your next step is done.
  const counts =
    app.status === 'APPLIED' || app.next_action === 'FOLLOW_UP' || app.next_action === 'SEND_EMAIL'
  const saveFailed = saveContact.isError && saveContact.variables === draft.to
  // Nothing sent there can arrive.
  const refused = saveFailed && hasStatus(saveContact.error, 422)
  const hint = refused
    ? errorMessage(saveContact.error, 'That address can’t receive email.')
    : found && draft.to === found
      ? FOUND_IN[contact.data?.source ?? 'EMAIL']
      : ''

  if (outcome?.state === 'sent') {
    return (
      <SentReceipt
        sent={outcome.unsureFrom ? { ...went, from: undefined } : went}
        note={`${
          outcome.unsureFrom
            ? 'It’s in the Sent folder of the mailbox it went from, or a copy is in its inbox. Replies come there too.'
            : `${usesPassword(went.from?.box) ? 'A copy is in your inbox' : 'It’s in your Sent folder'}, and replies come to your own inbox.`
        } Your next reminder counts from today.`}
        onClose={onClose}
      />
    )
  }

  const draftLink = {
    gmail: { href: gmailLink(draft), label: 'Open in Gmail' },
    outlook: { href: outlookLink(draft), label: 'Open in Outlook' },
    icloud: { href: mailAppLink(draft), label: 'Open in Mail' },
    yahoo: { href: mailAppLink(draft), label: 'Open in my mail app' },
    other: { href: mailAppLink(draft), label: 'Open in my mail app' },
  }[box ?? 'other']
  const newTab = box === 'gmail' || box === 'outlook'
  // A mailbox can go out from here, once it's connected and there is a pass.
  // Also when sending from here surely failed, such as at the daily limit.
  const asDraft = box && (!from || outcome?.state === 'failed')
  const offer = !from && mailbox?.providers.find((provider) => provider === box)

  return (
    <div>
      <MailboxPicker
        accounts={accounts}
        account={sender}
        others={others}
        box={box}
        offered={offered}
        disabled={sending}
        onPick={pick}
      />

      {/* One sheet, like an email, instead of a stack of boxes. Its foot sends it. */}
      <div className="mt-4 rounded-control border border-birch-300 bg-white">
        <div className={ROW}>
          <div className="flex items-baseline gap-3">
            <label htmlFor={`${id}-to`} className={ROW_LABEL}>
              To
            </label>
            <input
              ref={to}
              id={`${id}-to`}
              type="email"
              autoFocus
              autoComplete="off"
              maxLength={320}
              value={typed.to ?? found ?? ''}
              onChange={(event) => setTyped({ ...typed, to: event.target.value })}
              onBlur={keepAddress}
              aria-invalid={refused || undefined}
              aria-describedby={`${id}-hint`}
              placeholder="name@company.com"
              className={`${PLAIN} py-3 font-medium`}
            />
          </div>
          <p
            id={`${id}-hint`}
            role="status"
            className={`-mt-1.5 pb-3 text-sm empty:hidden sm:pl-19 ${refused ? 'font-medium text-berry' : 'text-bark-500'}`}
          >
            {hint}
            {found && draft.to === found && contact.data?.page && (
              <>
                {' '}
                <a
                  href={contact.data.page}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-2 hover:text-bark"
                >
                  See the page
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              </>
            )}
          </p>
          {/* Not while they only clear an address to type another. */}
          {contact.data && !found && !draft.to && !contact.data.none_exists && !sending && (
            <div className="pb-3 sm:pl-19">
              <MissingAddress
                app={app}
                onNone={() => {
                  // What they wrote stays, for a contact form or an address found later.
                  if (!edited.current) onClose()
                  else focusIfLost(() => to.current)
                }}
              />
            </div>
          )}
        </div>

        <div className={`${ROW} flex items-baseline gap-3`}>
          <label htmlFor={`${id}-subject`} className={ROW_LABEL}>
            Subject
          </label>
          <input
            id={`${id}-subject`}
            maxLength={300}
            value={draft.subject}
            onChange={(event) => {
              edited.current = true
              setTyped({ ...typed, subject: event.target.value })
            }}
            className={`${PLAIN} py-3 font-medium`}
          />
        </div>

        <div className={ROW}>
          <label htmlFor={`${id}-body`} className="sr-only">
            Message
          </label>
          <AutoTextarea
            id={`${id}-body`}
            minRows={6}
            maxLength={MAX_MESSAGE}
            value={draft.body}
            onChange={(event) => {
              edited.current = true
              setTyped({ ...typed, body: event.target.value })
            }}
            className={`${PLAIN} block py-4 leading-relaxed`}
          />
        </div>

        {(!resumes.data || versions.length > 0) && (
          <div className="border-b border-birch-200 p-3">
            {!resumes.data && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-1 text-sm text-bark-500">
                <p role="status">
                  {resumes.isError
                    ? 'Couldn’t load your resumes, so none goes with this email.'
                    : 'Loading your resumes…'}
                </p>
                {resumes.isError && (
                  <button type="button" onClick={() => void resumes.refetch()} className="btn-soft">
                    Try again
                  </button>
                )}
              </div>
            )}
            {versions.length > 0 && (
              <Select
                id={`${id}-resume`}
                label="Resume"
                hideLabel
                icon="file"
                value={resume ? String(resume.id) : ''}
                onChange={setPicked}
                options={[
                  { value: '', label: 'No resume' },
                  ...versions.map((version) => ({
                    value: String(version.id),
                    label: version.name,
                    hint:
                      version.id === app.resume_id
                        ? 'Sent with this application'
                        : version.is_default
                          ? 'Your default'
                          : undefined,
                  })),
                ]}
              />
            )}
            {asDraft && resume && (
              <p className="mt-2 flex items-start gap-2 px-1 text-sm text-bark-500">
                <Icon name="download" size={15} className="mt-0.5 shrink-0" />
                <span className="min-w-0 wrap-anywhere">
                  {resume.file_name} downloads with the draft, for you to attach.
                </span>
              </p>
            )}
          </div>
        )}

        {confirming && from && !refused ? (
          <div
            role="group"
            aria-label="Confirm"
            className="flex view-in flex-wrap items-center justify-between gap-3 rounded-b-control bg-honey-50 p-4"
          >
            <p className="min-w-0 grow basis-60 text-sm font-semibold wrap-anywhere">
              Send this to {draft.to} from {from}
              {resume ? ` with ${resume.file_name}` : ' without a resume'}?
            </p>
            <div className="flex flex-wrap gap-2">
              {!sending && (
                <button type="button" onClick={() => setConfirming(false)} className="btn-soft">
                  Go back
                </button>
              )}
              <button
                type="button"
                autoFocus
                aria-disabled={sending || undefined}
                onClick={() => void sendNow()}
                className="btn-primary aria-disabled:cursor-wait aria-disabled:opacity-70"
              >
                <Icon name="send" size={15} />
                {sending ? 'Sending…' : 'Yes, send it'}
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-b-control bg-birch-50 p-4">
            {!box && <p className="text-sm text-bark-700">Pick where to send it from, above.</p>}
            {offer && (
              <div className="mb-3">
                {locked ? <SendingOff billing={locked} /> : <ConnectMailbox providers={[offer]} />}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {from && (
                <button
                  type="button"
                  onClick={() => {
                    if (
                      !refused &&
                      to.current?.value &&
                      to.current.reportValidity() &&
                      draft.subject.trim()
                    ) {
                      setOutcome(undefined)
                      setConfirming(true)
                    } else to.current?.focus()
                  }}
                  className="btn-primary px-5"
                >
                  <Icon name="send" size={15} />
                  Send
                </button>
              )}
              {asDraft && (
                <a
                  href={draftLink.href}
                  {...(newTab && { target: '_blank', rel: 'noopener noreferrer' })}
                  onClick={openMailbox}
                  className={offer || from ? 'btn-soft' : 'btn-primary'}
                >
                  {draftLink.label}
                  {newTab && (
                    <>
                      <Icon name="external" size={15} />
                      <span className="sr-only">(opens in a new tab)</span>
                    </>
                  )}
                </a>
              )}
              {from && !asDraft && (
                <p className="min-w-0 text-sm wrap-anywhere text-bark-500">from {from}</p>
              )}
              <button
                type="button"
                onClick={() => {
                  void copy('message', draft.body)
                  written()
                }}
                className="btn-ghost ml-auto"
              >
                <Icon name={copied ? 'check' : 'note'} size={15} />
                {copied ? 'Copied' : 'Copy message'}
              </button>
              <span role="status" className="sr-only">
                {copied ? 'Message copied to the clipboard.' : ''}
              </span>
            </div>
            {asDraft && box === 'icloud' && (
              <p className="mt-3 text-sm text-bark-500">
                In Mail, check that From shows your iCloud address.
              </p>
            )}
          </div>
        )}
      </div>

      <div role="alert" className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 empty:hidden">
        {saveFailed && !refused && (
          <>
            <p className="text-sm font-medium text-berry">
              JobBear didn’t keep this address for next time. You can still send your email.
            </p>
            <button type="button" onClick={() => saveContact.mutate(draft.to)} className="btn-soft">
              Try again
            </button>
          </>
        )}
      </div>
      {/* Outside the send controls: these still count when a pass ends and the controls go. */}
      <p role="alert" className="mt-4 text-sm font-medium text-honey-800 empty:hidden">
        {warning?.message}
      </p>

      <p role="alert" className="mt-2 text-sm font-medium text-berry empty:hidden">
        {download.error
          ? errorMessage(download.error, 'The resume didn’t download. Get it from Resumes.')
          : ''}
      </p>
      <p role="alert" className="mt-2 text-sm font-medium text-berry empty:hidden">
        {outcome?.state === 'failed' || outcome?.state === 'unclear'
          ? outcome.state === 'unclear' && !from
            ? outcome.givenUp
            : outcome.message
          : outcome?.state === 'earlier'
            ? 'An earlier version already went out. This one didn’t.'
            : ''}
      </p>

      <div
        className={
          opened && counts
            ? 'mt-4 flex flex-wrap items-center justify-between gap-3 rounded-control border border-honey/50 bg-honey-50 p-4'
            : ''
        }
      >
        {/* Always here, so a screen reader notices when the question appears in it. */}
        <p role="status" className="min-w-0 grow basis-60 text-sm text-bark-700 empty:hidden">
          {opened && counts
            ? 'Did you send it? Say so, and your next reminder counts from today.'
            : ''}
        </p>
        {opened && counts && (
          <button
            type="button"
            aria-disabled={followedUp.isPending || undefined}
            onClick={() => {
              if (!followedUp.isPending) followedUp.mutate(undefined, { onSuccess: onClose })
            }}
            className="btn-honey aria-disabled:cursor-wait aria-disabled:opacity-70"
          >
            <Icon name="check" size={15} />
            {followedUp.isPending ? 'Saving…' : 'I sent it'}
          </button>
        )}
      </div>
      <p role="alert" className="mt-2 text-sm font-medium text-berry empty:hidden">
        {followedUp.error ? errorMessage(followedUp.error, 'That didn’t save. Try again.') : ''}
      </p>
    </div>
  )
}
