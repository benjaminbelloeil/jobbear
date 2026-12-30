import { useEffect, useId, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'

import { useAccount } from '../../hooks/useAccount'
import { useApplicationContact } from '../../hooks/useApplications'
import { useBilling } from '../../hooks/useBilling'
import { useCopy } from '../../hooks/useCopy'
import { LOOK_IN_SENT, type SendOutcome, useMailbox, useSendEmail } from '../../hooks/useMailbox'
import { useFollowedUp, useSaveContact } from '../../hooks/useMutations'
import { useDownloadResume, useResumes } from '../../hooks/useResumes'
import { errorMessage } from '../../lib/apiErrors'
import {
  firstDraft,
  gmailLink,
  mailAppLink,
  mentionResume,
  outlookLink,
} from '../../lib/emailDraft'
import { emailIsOff } from '../../lib/passes'
import type { Application } from '../../types'
import AutoTextarea from '../form/AutoTextarea'
import SendingOff from '../billing/SendingOff'
import ConnectGmailButton from '../email/ConnectGmail'
import Select from '../form/Select'
import Icon from '../Icon'
import Panel from '../Panel'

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

/** Write to the company from here, and send it from your own mailbox. */
export default function EmailCompanyPanel({ app }: { app: Application }) {
  const asked = useLocation().hash === WRITE
  const [writing, setWriting] = useState(asked)
  // Also when the address changes to #write later, such as with the Back button.
  const [wasAsked, setWasAsked] = useState(asked)
  if (asked !== wasAsked) {
    setWasAsked(asked)
    if (asked) setWriting(true)
  }
  const panel = useRef<HTMLDivElement>(null)
  const writeButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (asked) panel.current?.scrollIntoView?.({ block: 'start', behavior: 'instant' })
  }, [asked])
  const close = () => {
    setWriting(false)
    requestAnimationFrame(() => writeButton.current?.focus())
  }

  return (
    <div ref={panel} className="scroll-mt-24">
      <Panel
        title={`Email ${app.company?.name ?? 'the company'}`}
        description="It goes out from your own mailbox, so replies come to you."
        actions={
          !writing && (
            <button
              ref={writeButton}
              type="button"
              onClick={() => setWriting(true)}
              className="btn-soft"
            >
              <Icon name="mail" size={15} />
              Write email
            </button>
          )
        }
        className={writing ? '' : '[&>div]:mb-0'}
      >
        {writing && <Compose app={app} onClose={close} />}
      </Panel>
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
  const mailbox = useMailbox().data
  const billing = useBilling().data
  const locked = emailIsOff(billing) ? billing : undefined
  const from = locked ? undefined : mailbox?.email
  const send = useSendEmail()
  const [confirming, setConfirming] = useState(false)
  const [sending, setSending] = useState(false)
  const [outcome, setOutcome] = useState<SendOutcome>()
  // As it went out: the form can change while Gmail answers.
  const [went, setWent] = useState({ to: '', from: '' })
  // What the user has to know about an earlier email. Stays until one surely goes out.
  const [warning, setWarning] = useState<{ message: string; emailId: number }>()
  // An address typed for one company is not another's. The message can stay,
  // but a question already open was about the old one.
  const [companyId, setCompanyId] = useState(app.company_id)
  if (companyId !== app.company_id) {
    setCompanyId(app.company_id)
    setTyped((now) => ({ ...now, to: undefined }))
    setConfirming(false)
  }
  const sendNow = async () => {
    if (sending) return
    setSending(true)
    setWent({ to: draft.to, from: from ?? '' })
    keepAddress()
    const result = await send(app.id, draft, {
      resumeId: resume?.id ?? null,
      followUp: false,
      afterEmail: warning?.emailId ?? null,
    })
    setOutcome(result)
    if (result.state === 'sent') setWarning(undefined)
    if (result.state === 'ask') setWarning(result)
    if (result.state === 'maybe') {
      setWarning({
        message: 'Gmail didn’t answer, so it may have gone out. Look in your Sent folder.',
        emailId: result.emailId,
      })
    }
    setSending(false)
    setConfirming(false)
  }
  const keepAddress = () => {
    // Kept for the company, so the next email there doesn't ask again.
    if (draft.to && draft.to !== found && to.current?.validity.valid) saveContact.mutate(draft.to)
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
  const company = app.company?.name ?? 'this company'
  const hint = contact.isPending
    ? ''
    : contact.isError
      ? 'Couldn’t look up the address. You can type it.'
      : contact.isSearching
        ? `Looking for an address on ${company}’s website…`
        : !found
          ? `JobBear found no address for ${company}. Type one, and it’s kept for next time.`
          : draft.to === found
            ? FOUND_IN[contact.data?.source ?? 'EMAIL']
            : draft.to
              ? 'The address you typed. It’s kept for next time once you open your mailbox.'
              : 'Type an address to write to.'

  if (outcome?.state === 'sent') {
    return (
      <div role="status">
        <p className="font-medium">Sent to {went.to}.</p>
        <p className="mt-1 text-sm text-bark-500">
          It’s in your Sent folder, and replies come to {went.from}. Your next reminder counts from
          today.
        </p>
        <button type="button" onClick={onClose} className="btn-soft mt-3">
          Close
        </button>
      </div>
    )
  }

  return (
    <div>
      <label htmlFor={`${id}-to`} className="label">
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
        aria-describedby={`${id}-hint`}
        placeholder="name@company.com"
        className="mt-1.5 field"
      />
      <p id={`${id}-hint`} role="status" className="mt-1.5 min-h-5 text-sm text-bark-500">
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
      <div role="alert" className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-2 empty:hidden">
        {saveContact.isError && saveContact.variables === draft.to && (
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
      <label htmlFor={`${id}-subject`} className="mt-3 block label">
        Subject
      </label>
      <input
        id={`${id}-subject`}
        maxLength={300}
        value={draft.subject}
        onChange={(event) => setTyped({ ...typed, subject: event.target.value })}
        className="mt-1.5 field"
      />
      <label htmlFor={`${id}-body`} className="mt-4 block label">
        Message
      </label>
      <AutoTextarea
        id={`${id}-body`}
        minRows={6}
        maxLength={MAX_MESSAGE}
        value={draft.body}
        onChange={(event) => setTyped({ ...typed, body: event.target.value })}
        className="mt-1.5 field"
      />

      {!resumes.data && (
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-bark-500">
          <p role="status">
            {resumes.isError
              ? 'Couldn’t load your resumes, so none will download with this email.'
              : 'Loading your resumes… If you open your mailbox before they load, none will download.'}
          </p>
          {resumes.isError && (
            <button type="button" onClick={() => void resumes.refetch()} className="btn-soft">
              Try again
            </button>
          )}
        </div>
      )}
      {versions.length > 0 && (
        <div className="mt-4">
          <Select
            id={`${id}-resume`}
            label="Resume"
            icon="file"
            value={resume ? String(resume.id) : ''}
            onChange={setPicked}
            options={[
              { value: '', label: 'Don’t attach one' },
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
          {resume && (
            <p className="mt-1.5 text-sm text-bark-500">
              {from
                ? `${resume.file_name} goes with the email.`
                : `${resume.file_name} downloads when you open your mailbox. Attach it there: JobBear can’t do that for you.`}
            </p>
          )}
          <p role="alert" className="mt-1.5 text-sm font-medium text-berry empty:hidden">
            {download.error
              ? errorMessage(download.error, 'The resume didn’t download. Get it from Resumes.')
              : ''}
          </p>
        </div>
      )}

      {/* Outside the send controls: these still count when a pass ends and the controls go. */}
      <p role="alert" className="mt-5 text-sm font-medium text-honey-800 empty:hidden">
        {warning?.message}
      </p>
      {from && (
        <div className={warning ? 'mt-3' : 'mt-5'}>
          {confirming ? (
            <div role="group" aria-label="Confirm">
              <p className="font-medium wrap-anywhere">
                Send this to {draft.to} from {from}
                {resume ? `, with ${resume.file_name}` : ', without a resume'}?
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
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
                {!sending && (
                  <button type="button" onClick={() => setConfirming(false)} className="btn-soft">
                    Go back
                  </button>
                )}
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (to.current?.value && to.current.reportValidity() && draft.subject.trim()) {
                  setOutcome(undefined)
                  setConfirming(true)
                } else to.current?.focus()
              }}
              className="btn-primary"
            >
              <Icon name="send" size={15} />
              Send from {from}
            </button>
          )}
        </div>
      )}
      <p role="alert" className="mt-2 text-sm font-medium text-berry empty:hidden">
        {outcome?.state === 'failed' || outcome?.state === 'unclear'
          ? outcome.state === 'unclear' && !from
            ? LOOK_IN_SENT
            : outcome.message
          : outcome?.state === 'earlier'
            ? 'An earlier version already went out. This one didn’t.'
            : ''}
      </p>
      {mailbox?.available && !from && (
        <div className="mt-5">
          {locked ? <SendingOff billing={locked} /> : <ConnectGmailButton />}
        </div>
      )}

      {mailbox?.available && (
        <p className="mt-5 text-sm text-bark-500">Or finish it in your own mailbox:</p>
      )}
      <div className={`flex flex-wrap gap-2 ${mailbox?.available ? 'mt-2' : 'mt-5'}`}>
        <a
          href={gmailLink(draft)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={openMailbox}
          className={mailbox?.available ? 'btn-soft' : 'btn-primary'}
        >
          Open in Gmail
          <Icon name="external" size={15} />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
        <a
          href={outlookLink(draft)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={openMailbox}
          className="btn-soft"
        >
          Open in Outlook
          <Icon name="external" size={15} />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
        <a href={mailAppLink(draft)} onClick={openMailbox} className="btn-soft">
          Open in my mail app
        </a>
        <button
          type="button"
          onClick={() => {
            void copy('message', draft.body)
            written()
          }}
          className="btn-ghost"
        >
          <Icon name={copied ? 'check' : 'note'} size={15} />
          {copied ? 'Copied' : 'Copy message'}
        </button>
        <button type="button" onClick={onClose} className="btn-ghost">
          Close
        </button>
        <span role="status" className="sr-only">
          {copied ? 'Message copied to the clipboard.' : ''}
        </span>
      </div>

      {/* Always here, so a screen reader notices when the question appears in it. */}
      <p
        role="status"
        className={
          opened && counts ? 'mt-5 border-t border-birch-200 pt-4 text-sm text-bark-700' : ''
        }
      >
        {opened && counts
          ? 'Did you send it? JobBear can’t see that. Say so, and your next reminder counts from today.'
          : ''}
      </p>
      {opened && counts && (
        <div className="mt-3">
          <button
            type="button"
            aria-disabled={followedUp.isPending || undefined}
            onClick={() => {
              if (!followedUp.isPending) followedUp.mutate(undefined, { onSuccess: onClose })
            }}
            className="btn-soft aria-disabled:cursor-wait aria-disabled:opacity-70"
          >
            <Icon name="check" size={15} />
            {followedUp.isPending ? 'Saving…' : 'I sent it'}
          </button>
          <p role="alert" className="mt-2 text-sm font-medium text-berry empty:hidden">
            {followedUp.error ? errorMessage(followedUp.error, 'That didn’t save. Try again.') : ''}
          </p>
        </div>
      )}
    </div>
  )
}
