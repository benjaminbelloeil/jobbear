import { useState } from 'react'

import { useForwarding, useRotateForwarding } from '../hooks/useForwarding'
import type { Forwarding } from '../types'
import Icon from './Icon'
import Panel from './Panel'

const SELF_HOST_DOCS =
  'https://github.com/benjaminbelloeil/jobbear/blob/main/docs/self-hosting.md#3-connect-gmail'

/**
 * What to forward: hiring tools and the usual subject lines. Pasted into Gmail's "Has the
 * words" box. Job alerts still get through some of these; intake drops them before the AI
 * sees them (backend services/email_intake.py).
 */
export const FORWARD_FILTER =
  'from:(greenhouse.io OR lever.co OR ashbyhq.com OR myworkday.com OR icims.com OR smartrecruiters.com) ' +
  'OR subject:("your application" OR "thank you for applying" OR interview OR offer)'

const OUTLOOK_WORDS = 'application, applying, interview, offer'

type Provider = 'gmail' | 'outlook'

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

function Steps({ provider, address }: { provider: Provider; address: string }) {
  const { copied, copy } = useCopy()
  const filter = provider === 'gmail' ? FORWARD_FILTER : OUTLOOK_WORDS
  const filterBox = (
    <div className="mt-2 flex flex-wrap items-start gap-2">
      <code className="min-w-0 flex-1 rounded-control bg-birch px-3 py-2 font-mono text-xs leading-relaxed break-words text-bark">
        {filter}
      </code>
      <button type="button" className="btn-soft" onClick={() => void copy('filter', filter)}>
        <Icon name={copied === 'filter' ? 'check' : 'note'} size={15} />
        {copied === 'filter' ? 'Copied' : provider === 'gmail' ? 'Copy filter' : 'Copy words'}
      </button>
    </div>
  )

  const steps =
    provider === 'gmail'
      ? [
          <>
            In Gmail, open <b>Settings → See all settings → Forwarding and POP/IMAP</b>, choose{' '}
            <b>Add a forwarding address</b> and paste{' '}
            <span className="font-mono break-all">{address}</span>.
          </>,
          <>
            Gmail sends a confirmation email to that address. It appears above within a minute:
            press <b>Confirm in Gmail</b>. Leave forwarding itself <b>off</b>: the filter below
            sends only job email, not your whole inbox.
          </>,
          <>
            Open <b>Filters and Blocked Addresses → Create a new filter</b>, paste this into{' '}
            <b>Has the words</b>, then choose <b>Forward it to</b> your JobBear address.
            {filterBox}
          </>,
        ]
      : [
          <>
            In Outlook, open <b>Settings → Mail → Rules → Add new rule</b>.
          </>,
          <>
            Condition: <b>Subject or body includes</b> these words.
            {filterBox}
          </>,
          <>
            Action: <b>Forward to</b> <span className="font-mono break-all">{address}</span>, then
            save. Outlook needs no confirmation. If it says forwarding is turned off for your
            account, your work or school admin has blocked it.
          </>,
        ]

  return (
    <>
      <ol className="space-y-4">
        {steps.map((step, index) => (
          <li key={index} className="flex gap-3 text-sm text-bark-700">
            <span
              aria-hidden
              className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-bark text-xs font-semibold text-birch-50 tabular-nums"
            >
              {index + 1}
            </span>
            <div className="min-w-0 flex-1 pt-0.5">{step}</div>
          </li>
        ))}
      </ol>
      <p className="sr-only" aria-live="polite">
        {copied === 'filter' ? 'Copied to the clipboard.' : ''}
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
 * Rendered outside the tab's read-only fieldset (pages/Settings.tsx): copying and replacing
 * the address work today, unlike the Gmail options that still come from .env.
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
          Couldn’t load your address. Is the API running?{' '}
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
  const [provider, setProvider] = useState<Provider>('gmail')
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
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-semibold text-bark">Set it up</h3>
          <div
            role="group"
            aria-label="Your email provider"
            className="flex gap-1 rounded-control bg-birch p-1"
          >
            {(['gmail', 'outlook'] as const).map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={provider === id}
                onClick={() => setProvider(id)}
                className={`rounded-control px-3 py-1.5 text-sm font-medium transition-colors ${
                  provider === id ? 'bg-white text-bark shadow-sm' : 'text-bark-500 hover:text-bark'
                }`}
              >
                {id === 'gmail' ? 'Gmail' : 'Outlook'}
              </button>
            ))}
          </div>
        </div>
        <Steps provider={provider} address={address} />
      </div>
    </>
  )
}
