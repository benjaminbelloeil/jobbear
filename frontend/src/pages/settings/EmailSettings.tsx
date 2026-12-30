import { useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

import EmailOff from '../../components/billing/EmailOff'
import EmailActivityChart from '../../components/charts/EmailActivityChart'
import ChipInput from '../../components/email/ChipInput'
import MailboxPanel from '../../components/email/MailboxPanel'
import type { Provider } from '../../components/email/forwardingSteps'
import { PROVIDERS } from '../../components/email/forwardingProviders'
import { ForwardingGuide } from '../../components/ForwardingSetup'
import Icon from '../../components/Icon'
import Panel from '../../components/Panel'
import ErrorPanel from '../../components/states/ErrorPanel'
import { SettingsTabSkeleton } from '../../components/states/skeletons'
import { useBilling } from '../../hooks/useBilling'
import { useCopy } from '../../hooks/useCopy'
import { useEmailActivity } from '../../hooks/useEmailActivity'
import { useForwarding, useRotateForwarding } from '../../hooks/useForwarding'
import { usePreferences, useUpdatePreferences } from '../../hooks/usePreferences'
import { emailIsOff } from '../../lib/passes'
import { ago } from '../../lib/time'
import type { EmailActivity, Forwarding } from '../../types'

const SELF_HOST_DOCS =
  'https://github.com/benjaminbelloeil/jobbear/blob/main/docs/self-hosting.md#3-connect-gmail'

/** Settings → Email: your private address, what came in, who to ignore, and the setup. */
export default function EmailSettings() {
  const forwarding = useForwarding()
  const activity = useEmailActivity()
  const billing = useBilling().data

  if (forwarding.isPending) return <SettingsTabSkeleton tab="email" />
  if (forwarding.isError)
    return (
      <div className="space-y-6">
        <ErrorPanel
          error={forwarding.error}
          what="your address"
          onRetry={() => void forwarding.refetch()}
          compact
        />
        <MailboxPanel />
      </div>
    )

  const data = forwarding.data
  const { address } = data
  const works = data.last_email_at !== null
  const locked = emailIsOff(billing) ? billing : undefined

  // No email was ever set up, and JobBear wouldn’t read it yet: one next step, not a guide.
  if (locked && !works)
    return (
      <div className="space-y-6">
        <EmailOff billing={locked} />
        <MailboxPanel />
      </div>
    )

  return (
    <div className="space-y-6">
      {locked && <EmailOff billing={locked} />}
      {data.enabled && address ? (
        <Connection data={data} address={address} activity={activity.data} />
      ) : (
        <SelfHosted data={data} />
      )}

      {data.enabled && address && !works && (
        <Panel
          id="setup"
          title="Set up forwarding"
          icon="send"
          description="About five minutes, once. After that, replies sort themselves."
        >
          <ForwardingGuide data={data} address={address} />
        </Panel>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel
          title="What came in"
          icon="chart"
          description="Email per day over the last 30 days, and what JobBear did with it."
        >
          {activity.isError ? (
            <ErrorPanel
              error={activity.error}
              what="your email numbers"
              onRetry={() => void activity.refetch()}
              compact
            />
          ) : !activity.data ? (
            <div className="h-64" aria-busy="true" aria-label="Counting your email" />
          ) : activity.data.received === 0 ? (
            <p className="text-sm leading-relaxed text-bark-500">
              No email in the last 30 days. Once some arrives, you’ll see here how much of it
              JobBear handled without you.
            </p>
          ) : (
            <EmailActivityChart activity={activity.data} />
          )}
        </Panel>
        <BlockedSenders />
      </div>

      {data.enabled && address && works ? (
        <Mailboxes data={data} address={address} />
      ) : (
        <MailboxPanel />
      )}
    </div>
  )
}

/** Both ways a mailbox works with JobBear, side by side: email coming in, and email going out. */
function Mailboxes({ data, address }: { data: Forwarding; address: string }) {
  const [guide, setGuide] = useState<Provider>()
  const opened = useRef<HTMLHeadingElement>(null)
  const id = useId()
  return (
    <>
      {/* One column when this server can't send, and there is no second card. */}
      <div className="grid gap-6 lg:auto-cols-fr lg:grid-flow-col">
        <Panel
          title="Forwarding setup"
          icon="inbox"
          description="Add another inbox, or change which emails you send."
          className="flex flex-col"
        >
          <div className="grid flex-1 gap-2.5 lg:auto-rows-fr">
            {PROVIDERS.map(({ id: provider, label, detail, mark }) => (
              <button
                key={provider}
                type="button"
                aria-label={`Set up ${label}`}
                aria-describedby={`${id}-${provider}`}
                onClick={() => {
                  setGuide(provider)
                  requestAnimationFrame(() => {
                    opened.current?.focus({ preventScroll: true })
                    opened.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
                  })
                }}
                className="group connect-row"
              >
                <span className="connect-logo">{mark}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{label}</span>
                  <span id={`${id}-${provider}`} className="block text-sm text-bark-500">
                    {detail}
                  </span>
                </span>
                <span className="connect-go">
                  Set up
                  <Icon
                    name="arrowRight"
                    size={14}
                    className="transition-transform duration-200 ease-arrive group-hover:translate-x-0.5"
                  />
                </span>
              </button>
            ))}
          </div>
        </Panel>
        <MailboxPanel />
      </div>
      {guide && (
        <section id="setup" aria-labelledby={`${id}-guide`} className="view-in panel p-5 sm:p-6">
          <div className="mb-6 flex items-center justify-between gap-3">
            <h2
              ref={opened}
              id={`${id}-guide`}
              tabIndex={-1}
              className="scroll-mt-24 text-lg font-bold tracking-tight outline-none"
            >
              Set up forwarding
            </h2>
            <button type="button" className="btn-soft" onClick={() => setGuide(undefined)}>
              Close
            </button>
          </div>
          <ForwardingGuide key={guide} data={data} address={address} start={guide} />
        </section>
      )}
    </>
  )
}

/** The dark band at the top: the address, whether it works, and the month in numbers. */
function Connection({
  data,
  address,
  activity,
}: {
  data: Forwarding
  address: string
  activity: EmailActivity | undefined
}) {
  const { copied, copy } = useCopy()
  const done = copied === 'address'
  const status = data.last_email_at
    ? { label: 'Working', dot: 'bg-pine', chip: 'bg-pine-50 text-pine-700' }
    : data.confirmation
      ? { label: 'Confirm in Gmail', dot: 'bg-honey-600', chip: 'bg-honey text-bark' }
      : { label: 'Not set up yet', dot: 'bg-bark-400', chip: 'bg-birch-200 text-bark-700' }
  const number = (value: number | undefined) => value ?? '–'

  return (
    <section
      aria-labelledby="connection-title"
      className="rounded-panel bg-bark p-6 text-birch-50 sm:p-7"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 id="connection-title" className="text-lg font-bold tracking-tight">
          Your JobBear address
        </h2>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${status.chip}`}
        >
          <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${status.dot}`} />
          {status.label}
        </span>
      </div>
      <p className="mt-1 max-w-[65ch] text-sm text-birch-300">
        Email you forward here is read, matched to an application and filed. Only you know it.
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3">
        <p className="min-w-0 font-mono text-base break-all text-honey select-all sm:text-xl">
          {address}
        </p>
        <button type="button" className="btn-honey" onClick={() => void copy('address', address)}>
          <Icon name={done ? 'check' : 'note'} size={15} />
          {done ? 'Copied' : 'Copy address'}
        </button>
        <span className="sr-only" aria-live="polite">
          {done ? 'Address copied to the clipboard.' : ''}
        </span>
      </div>

      <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-birch/15 pt-5 sm:grid-cols-4">
        {[
          {
            label: 'Newest email',
            value: data.last_email_at ? ago(data.last_email_at) : 'None yet',
          },
          { label: 'Received in 30 days', value: number(activity?.received) },
          { label: 'Statuses updated', value: number(activity?.updated) },
          { label: 'Waiting in your Inbox', value: number(activity?.waiting), to: '/inbox' },
        ].map((stat) => (
          <div key={stat.label}>
            <dt className="text-xs text-birch-300">{stat.label}</dt>
            <dd className="mt-1 font-semibold tabular-nums">
              {stat.to && activity?.waiting ? (
                <Link to={stat.to} className="underline underline-offset-4 hover:text-honey">
                  {stat.value}
                </Link>
              ) : (
                stat.value
              )}
            </dd>
          </div>
        ))}
      </dl>
      <div className="mt-5 border-t border-birch/15 pt-4">
        <RotateAddress />
      </div>
    </section>
  )
}

function RotateAddress() {
  const rotate = useRotateForwarding()
  const [asking, setAsking] = useState(false)

  if (!asking)
    return (
      <button
        type="button"
        className="inline-flex items-center gap-2 text-sm text-birch-300 underline-offset-4 hover:text-birch-50 hover:underline"
        onClick={() => setAsking(true)}
      >
        <Icon name="refresh" size={14} />
        Getting spam here? Get a new address
      </button>
    )
  return (
    <div
      role="group"
      aria-label="Replace your forwarding address"
      className="flex flex-wrap items-center gap-2 text-sm text-birch-300"
    >
      <p className="w-full">
        The old address stops working at once, so you’ll paste the new one into your filter.
      </p>
      <button
        type="button"
        className="btn-honey"
        aria-disabled={rotate.isPending}
        onClick={() => {
          if (rotate.isPending) return
          rotate.mutate(undefined, { onSuccess: () => setAsking(false) })
        }}
      >
        {rotate.isPending ? 'Replacing…' : 'Replace it'}
      </button>
      <button type="button" className="btn-outline-light" onClick={() => setAsking(false)}>
        Keep this one
      </button>
      {rotate.isError && (
        <p role="alert" className="w-full text-birch-50">
          The address wasn’t replaced. Try again in a moment.
        </p>
      )}
    </div>
  )
}

function SelfHosted({ data }: { data: Forwarding }) {
  return (
    <Panel
      title="How email gets in"
      icon="mail"
      description="This JobBear runs for one person, so it has no personal addresses."
    >
      <p className="max-w-[65ch] text-sm leading-relaxed text-bark-700">
        {data.last_email_at
          ? `Newest email arrived ${ago(data.last_email_at)}. `
          : 'No email has arrived yet. '}
        Anything sent to its intake goes straight to your account.{' '}
        <a
          href={SELF_HOST_DOCS}
          target="_blank"
          rel="noreferrer"
          className="font-semibold text-bark underline underline-offset-2"
        >
          Connect Gmail or forwarding
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      </p>
    </Panel>
  )
}

// Same rule as the server (schemas/preferences.py): an address, or a domain with a dot.
const SENDER = /^(?:[^@\s,]+@)?[a-z0-9-]+(?:\.[a-z0-9-]+)+$/
const parseSenders = (text: string) =>
  text
    .split(/[\s,]+/)
    .map((entry) => entry.toLowerCase().replace(/^@/, ''))
    .filter(Boolean)
const senderProblem = (entry: string) =>
  SENDER.test(entry) ? null : `“${entry}” isn’t an email address or a domain like company.com.`

function BlockedSenders() {
  const preferences = usePreferences()
  const update = useUpdatePreferences()
  // While a save is on its way, show the list being saved, so a chip doesn't flicker back.
  const saved = preferences.data?.blocked_senders ?? []
  const shown = update.isPending ? (update.variables.blocked_senders ?? saved) : saved

  return (
    <Panel
      title="Never read from"
      icon="x"
      description="Senders JobBear drops: not stored, not shown to the AI."
      className="flex flex-col"
    >
      {preferences.isError ? (
        <ErrorPanel
          error={preferences.error}
          what="this list"
          onRetry={() => void preferences.refetch()}
          compact
        />
      ) : !preferences.data ? (
        <div className="h-32" aria-busy="true" aria-label="Loading your list" />
      ) : (
        <ChipInput
          label="Skip these senders"
          values={shown}
          onChange={(blocked_senders) => {
            update.mutate({ blocked_senders })
          }}
          parse={parseSenders}
          problem={senderProblem}
          placeholder="company.com"
          hint="A domain covers everyone there."
        />
      )}
      {/* The card is as tall as the chart beside it: what is skipped anyway sits at its foot. */}
      <div className="mt-auto pt-5">
        <p className="flex items-start gap-2 border-t border-birch-200 pt-4 text-sm text-bark-500">
          <Icon name="check" size={16} className="mt-0.5 shrink-0 text-pine" />
          Job alerts from LinkedIn, Indeed and Glassdoor are always skipped.
        </p>
      </div>
      {update.isError && (
        <p role="alert" className="field-error">
          The list wasn’t saved. Try again in a moment.
        </p>
      )}
    </Panel>
  )
}
