import { type ReactNode, useId, useState } from 'react'

import { useForwarding, useRotateForwarding } from '../hooks/useForwarding'
import { DEFAULT_KEYWORDS, gmailFilter, parseKeywords } from '../lib/forwardingFilter'
import type { Forwarding } from '../types'
import Icon from './Icon'
import Panel from './Panel'

const SELF_HOST_DOCS =
  'https://github.com/benjaminbelloeil/jobbear/blob/main/docs/self-hosting.md#3-connect-gmail'

type Provider = 'gmail' | 'outlook' | 'other'
/** Only job email (picked by words), or a copy of everything. */
type Scope = 'keywords' | 'all'

const PROVIDERS: { id: Provider; label: string }[] = [
  { id: 'gmail', label: 'Gmail' },
  { id: 'outlook', label: 'Outlook' },
  { id: 'other', label: 'Other' },
]

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })

/** "2 hours ago", "5 minutes ago", from an ISO time. */
function ago(iso: string): string {
  const minutes = Math.round((new Date(iso).getTime() - Date.now()) / 60_000)
  if (Math.abs(minutes) < 60) return relative.format(minutes, 'minute')
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 48) return relative.format(hours, 'hour')
  return relative.format(Math.round(hours / 24), 'day')
}

/** Copy text, then say so for two seconds. */
function useCopy() {
  const [copied, setCopied] = useState<string | null>(null)
  const copy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(id)
      window.setTimeout(() => setCopied((current) => (current === id ? null : current)), 2000)
    } catch {
      setCopied(null)
    }
  }
  return { copied, copy }
}

/** Where the setup stands, worked out from GET /forwarding. */
function Progress({ data }: { data: Forwarding }) {
  if (data.last_email_at) {
    return (
      <p className="flex items-start gap-3 rounded-control bg-pine-50 px-4 py-3 text-sm text-pine-700">
        <Icon name="check" size={18} className="mt-0.5 shrink-0" />
        <span>
          <span className="font-semibold">Forwarding works.</span> Newest email arrived{' '}
          {ago(data.last_email_at)}.
        </span>
      </p>
    )
  }
  if (data.confirmation) {
    const { code, link } = data.confirmation
    return (
      <div className="rounded-control bg-honey-50 px-4 py-3 text-sm text-bark-700 ring-1 ring-honey/40 ring-inset">
        <p className="flex items-start gap-3">
          <Icon name="key" size={18} className="mt-0.5 shrink-0 text-honey-800" />
          <span>
            <span className="font-semibold text-bark">Gmail wants you to confirm.</span> Its
            confirmation email reached your address, so there’s nothing to look for.
            {code && (
              <>
                {' '}
                Code: <span className="font-mono font-semibold text-bark tabular-nums">{code}</span>
              </>
            )}
          </span>
        </p>
        <a href={link} target="_blank" rel="noreferrer noopener" className="btn-honey mt-3 ml-7">
          Confirm in Gmail
          <Icon name="external" size={14} />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      </div>
    )
  }
  return (
    <p className="flex items-start gap-3 rounded-control bg-birch px-4 py-3 text-sm text-bark-700">
      <Icon name="clock" size={18} className="mt-0.5 shrink-0 text-bark-500" />
      <span>
        <span className="font-semibold text-bark">Waiting for your first email.</span> This updates
        by itself: Gmail’s confirmation code shows up here, then a tick once mail arrives.
      </span>
    </p>
  )
}

/** The settings path to click through, e.g. Settings › Mail › Rules. */
function Path({ children }: { children: ReactNode }) {
  return <b className="font-semibold text-bark">{children}</b>
}

function Address({ children }: { children: string }) {
  return <span className="font-mono text-[0.92em] break-all text-bark">{children}</span>
}

/** Text to paste somewhere else, with its copy button. */
function CopyBox({ id, text, label }: { id: string; text: string; label: string }) {
  const { copied, copy } = useCopy()
  return (
    <span className="mt-2 flex flex-wrap items-start gap-2">
      <code className="min-w-0 flex-1 basis-60 rounded-control bg-birch px-3 py-2 font-mono text-xs leading-relaxed break-words text-bark">
        {text}
      </code>
      <button type="button" className="btn-soft" onClick={() => void copy(id, text)}>
        <Icon name={copied === id ? 'check' : 'note'} size={15} />
        {copied === id ? 'Copied' : label}
      </button>
      <span className="sr-only" aria-live="polite">
        {copied === id ? 'Copied to the clipboard.' : ''}
      </span>
    </span>
  )
}

function stepsFor(
  provider: Provider,
  scope: Scope,
  address: string,
  keywords: string[],
): ReactNode[] {
  const to = <Address>{address}</Address>
  if (provider === 'gmail') {
    const confirm = [
      <>
        On a computer, open Gmail’s{' '}
        <Path>Settings › See all settings › Forwarding and POP/IMAP</Path>, press{' '}
        <Path>Add a forwarding address</Path> and paste {to}.
      </>,
      <>
        Gmail emails that address to check it’s yours. JobBear catches the email: within a minute a{' '}
        <Path>Confirm in Gmail</Path> button appears at the top of this guide. Press it.
      </>,
    ]
    if (scope === 'all')
      return [
        ...confirm,
        <>
          Reload Gmail’s <Path>Forwarding and POP/IMAP</Path> page, choose{' '}
          <Path>Forward a copy of incoming mail to</Path> your JobBear address, and leave the second
          menu on <Path>keep Gmail’s copy in the Inbox</Path>.
        </>,
        <>
          Press <Path>Save Changes</Path> at the bottom of the page.
        </>,
      ]
    return [
      ...confirm,
      <>
        Leave forwarding itself <Path>disabled</Path> on that page: it would send your whole inbox.
        Open <Path>Filters and Blocked Addresses › Create a new filter</Path> instead, and paste
        this into <Path>Has the words</Path>:
        <CopyBox id="filter" text={gmailFilter(keywords)} label="Copy filter" />
      </>,
      <>
        Press <Path>Create filter</Path>, tick <Path>Forward it to</Path>, pick your JobBear
        address, and press <Path>Create filter</Path> again. It applies to new email from now on.
      </>,
    ]
  }
  if (provider === 'outlook') {
    if (scope === 'all')
      return [
        <>
          On outlook.com or in the Outlook app, open <Path>Settings › Mail › Forwarding</Path>.
        </>,
        <>
          Turn on <Path>Enable forwarding</Path> and paste {to}.
        </>,
        <>
          Tick <Path>Keep a copy of forwarded messages</Path>, so nothing leaves your inbox, then
          press <Path>Save</Path>.
        </>,
      ]
    return [
      <>
        On outlook.com or in the Outlook app, open <Path>Settings › Mail › Rules</Path> and press{' '}
        <Path>Add new rule</Path>. Name it “JobBear”.
      </>,
      <>
        Under <Path>Add a condition</Path>, choose <Path>Subject includes</Path> and add these one
        at a time, pressing Enter after each:
        <CopyBox id="words" text={keywords.join(', ')} label="Copy words" />
      </>,
      <>
        Under <Path>Add an action</Path>, choose <Path>Forward to</Path>, paste {to}, and press{' '}
        <Path>Save</Path>.
      </>,
    ]
  }
  return [
    <>
      In your email’s settings, look for{' '}
      {scope === 'all' ? <Path>Forwarding</Path> : <Path>Filters or Rules</Path>}. iCloud, Yahoo,
      Proton and most work accounts have one.
    </>,
    scope === 'all' ? (
      <>Forward to {to}, and choose to keep a copy in your inbox.</>
    ) : (
      <>
        Make a rule for when the subject contains any of these words:
        <CopyBox id="words" text={keywords.join(', ')} label="Copy words" />
      </>
    ),
    scope === 'all' ? (
      <>
        No automatic forwarding there? Forward single emails to the address by hand. That works too.
      </>
    ) : (
      <>
        Set the action to forward to {to}. No rules there? Forward single emails to the address by
        hand. That works too.
      </>
    ),
  ]
}

/** Which emails to send, then the steps for the chosen provider. */
function Steps({ address }: { address: string }) {
  const [provider, setProvider] = useState<Provider>('gmail')
  const [scope, setScope] = useState<Scope>('keywords')
  const [text, setText] = useState(DEFAULT_KEYWORDS.join(', '))
  const wordsId = useId()
  const scopeName = useId()
  const keywords = parseKeywords(text)
  const steps = stepsFor(provider, scope, address, keywords)

  return (
    <>
      <fieldset>
        <legend className="font-semibold text-bark">What should reach JobBear?</legend>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="choice">
            <input
              type="radio"
              name={scopeName}
              className="radio"
              checked={scope === 'keywords'}
              onChange={() => setScope('keywords')}
            />
            <span>
              <span className="block font-medium">Only job emails</span>
              <span className="mt-1 block text-sm text-bark-500">
                Recommended. The rest of your inbox never leaves your account.
              </span>
            </span>
          </label>
          <label className="choice">
            <input
              type="radio"
              name={scopeName}
              className="radio"
              checked={scope === 'all'}
              onChange={() => setScope('all')}
            />
            <span>
              <span className="block font-medium">Every email</span>
              <span className="mt-1 block text-sm text-bark-500">
                Nothing gets missed. Best for an address you only use for job hunting.
              </span>
            </span>
          </label>
        </div>
      </fieldset>

      {scope === 'keywords' ? (
        <div className="mt-4">
          <label htmlFor={wordsId} className="label">
            Words to look for in the subject
          </label>
          <textarea
            id={wordsId}
            rows={2}
            value={text}
            onChange={(event) => setText(event.target.value)}
            aria-describedby={`${wordsId}-hint`}
            className="mt-1.5 field"
          />
          <p id={`${wordsId}-hint`} className="hint">
            {keywords.length === 0
              ? 'Add at least one word, or go back to the suggested ones.'
              : 'Separate them with commas. Add your own, like a company’s name; the steps below update.'}{' '}
            {text !== DEFAULT_KEYWORDS.join(', ') && (
              <button
                type="button"
                className="font-semibold text-bark underline underline-offset-2"
                onClick={() => setText(DEFAULT_KEYWORDS.join(', '))}
              >
                Use the suggested words
              </button>
            )}
          </p>
        </div>
      ) : (
        <p className="mt-4 text-sm leading-relaxed text-bark-700">
          JobBear stores a copy of every email you forward, and its AI reads the subject and first
          lines to find the ones about jobs. Use your job-hunting address, not one with private
          mail.
        </p>
      )}

      <div className="mt-6 mb-4 flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold text-bark">Set it up</h3>
        <div
          role="group"
          aria-label="Your email provider"
          className="flex gap-1 rounded-control bg-birch p-1"
        >
          {PROVIDERS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={provider === id}
              onClick={() => setProvider(id)}
              className={`rounded-control px-3 py-1.5 text-sm font-medium transition-colors ${
                provider === id ? 'bg-white text-bark shadow-sm' : 'text-bark-500 hover:text-bark'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <ol className="space-y-4">
        {steps.map((step, index) => (
          <li key={`${provider}-${scope}-${index}`} className="flex gap-3 text-sm text-bark-700">
            <span
              aria-hidden
              className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-bark text-xs font-semibold text-birch-50 tabular-nums"
            >
              {index + 1}
            </span>
            <div className="min-w-0 flex-1 pt-0.5 leading-relaxed">{step}</div>
          </li>
        ))}
      </ol>
      <p className="mt-5 text-sm leading-relaxed text-bark-500">
        {provider === 'outlook' &&
          'If Outlook says forwarding is turned off, your work or school has blocked it: use a personal address, or forward by hand. '}
        To test it, send yourself an email
        {scope === 'keywords' && keywords[0] ? ` with “${keywords[0]}” in the subject` : ''} from
        another address. The line at the top changes to “Forwarding works” once it arrives.
      </p>
    </>
  )
}

function RotateAddress() {
  const rotate = useRotateForwarding()
  const [asking, setAsking] = useState(false)

  if (!asking) {
    return (
      <button type="button" className="btn-ghost" onClick={() => setAsking(true)}>
        <Icon name="refresh" size={15} />
        Get a new address
      </button>
    )
  }
  return (
    <div
      role="group"
      aria-label="Replace your forwarding address"
      className="flex max-w-md flex-wrap items-center gap-2 text-sm text-bark-700"
    >
      <span className="w-full">
        The old address stops working at once, so you’ll paste the new one into your filter.
      </span>
      <button
        type="button"
        className="btn-soft"
        aria-disabled={rotate.isPending}
        onClick={() => {
          if (rotate.isPending) return
          rotate.mutate(undefined, { onSuccess: () => setAsking(false) })
        }}
      >
        {rotate.isPending ? 'Replacing…' : 'Replace it'}
      </button>
      <button type="button" className="btn-ghost" onClick={() => setAsking(false)}>
        Keep this one
      </button>
      {rotate.isError && (
        <p role="alert" className="w-full text-berry">
          The address wasn’t replaced. Try again in a moment.
        </p>
      )}
    </div>
  )
}

/**
 * Settings → Email: your private forwarding address and a guided setup (6.8e).
 *
 * The whole Email tab on the hosted app, where forwarding is the only way in.
 */
export default function ForwardingSetup() {
  const forwarding = useForwarding()

  if (forwarding.isPending) {
    return (
      <Panel title="Your forwarding address" icon="send">
        <div className="space-y-3" aria-busy="true" aria-label="Loading your address">
          <div className="h-11 animate-pulse rounded-control bg-birch motion-reduce:animate-none" />
          <div className="h-16 animate-pulse rounded-control bg-birch motion-reduce:animate-none" />
        </div>
      </Panel>
    )
  }

  if (forwarding.isError) {
    return (
      <Panel title="Your forwarding address" icon="send">
        <p role="alert" className="rounded-control bg-berry-50 px-4 py-3 text-sm text-berry">
          Couldn’t load your address.{' '}
          <button
            type="button"
            className="font-semibold underline underline-offset-2"
            onClick={() => void forwarding.refetch()}
          >
            Try again
          </button>
        </p>
      </Panel>
    )
  }

  const data = forwarding.data
  if (!data.enabled || !data.address) {
    return (
      <Panel
        title="Forwarding"
        icon="send"
        description="This JobBear runs for one person, so it has no personal addresses."
      >
        <p className="text-sm text-bark-700">
          Email sent to its intake goes straight to your account.{' '}
          <a
            href={SELF_HOST_DOCS}
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-bark underline underline-offset-2"
          >
            How email gets in when you self-host
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </p>
      </Panel>
    )
  }

  return (
    <Panel
      id="forwarding"
      title="Your forwarding address"
      icon="send"
      description="Forward job email here and JobBear sorts it. Only you know this address."
      actions={<RotateAddress />}
    >
      <ForwardingGuide data={data} address={data.address} />
    </Panel>
  )
}

/**
 * The address with a copy button, where the setup stands, and the Gmail/Outlook steps.
 * Shared by Settings → Email and the onboarding email step on the hosted app.
 */
export function ForwardingGuide({ data, address }: { data: Forwarding; address: string }) {
  const { copied, copy } = useCopy()
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <input
          readOnly
          value={address}
          aria-label="Your forwarding address"
          onFocus={(event) => event.currentTarget.select()}
          className="w-full min-w-0 rounded-control border border-birch-200 bg-white px-3.5 py-2.5 font-mono text-sm text-bark focus-visible:outline-2 focus-visible:outline-honey sm:w-auto sm:flex-1"
        />
        <button type="button" className="btn-honey" onClick={() => void copy('address', address)}>
          <Icon name={copied === 'address' ? 'check' : 'note'} size={15} />
          {copied === 'address' ? 'Copied' : 'Copy address'}
        </button>
        <p className="sr-only" aria-live="polite">
          {copied === 'address' ? 'Address copied to the clipboard.' : ''}
        </p>
      </div>

      <div className="mt-4">
        <Progress data={data} />
      </div>

      <div className="mt-6 border-t border-birch-200 pt-5">
        <Steps address={address} />
      </div>
    </>
  )
}
