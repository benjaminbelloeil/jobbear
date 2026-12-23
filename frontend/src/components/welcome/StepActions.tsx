import { type FormEvent, useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'

import { useBilling } from '../../hooks/useBilling'
import { useForwarding } from '../../hooks/useForwarding'
import { useSyncEmails } from '../../hooks/useMutations'
import { useOnboarding, useUpdatePreferences } from '../../hooks/usePreferences'
import { useAiTest } from '../../hooks/useSystemStatus'
import { emailIsOff } from '../../lib/passes'
import type { OnboardingItem } from '../../types'
import EmailOff from '../billing/EmailOff'
import { AddressRow, ForwardingGuide } from '../ForwardingSetup'
import Icon from '../Icon'
import NotionImport from '../NotionImport'
import GoalWeek from './GoalWeek'

const GOAL_PRESETS = [10, 20, 35] as const
const GMAIL_DOCS =
  'https://github.com/benjaminbelloeil/jobbear/blob/main/docs/self-hosting.md#3-connect-gmail'

/** Re-read the checklist: forwarded email arrives on its own, so there is nothing to run. */
function CheckAgain() {
  const onboarding = useOnboarding()
  return (
    <button
      type="button"
      className="btn-soft"
      aria-disabled={onboarding.isFetching}
      onClick={() => {
        if (!onboarding.isFetching) void onboarding.refetch()
      }}
    >
      <Icon
        name="refresh"
        size={15}
        className={onboarding.isFetching ? 'animate-spin motion-reduce:animate-none' : ''}
      />
      {onboarding.isFetching ? 'Checking…' : 'Check again'}
    </button>
  )
}

function SyncNow({ primary }: { primary: boolean }) {
  const sync = useSyncEmails()
  return (
    <>
      <button
        type="button"
        className={primary ? 'btn-honey' : 'btn-soft'}
        aria-disabled={sync.isPending}
        onClick={() => {
          if (!sync.isPending) sync.mutate()
        }}
      >
        <Icon
          name="refresh"
          size={15}
          className={sync.isPending ? 'animate-spin motion-reduce:animate-none' : ''}
        />
        {sync.isPending ? 'Syncing…' : 'Sync now'}
      </button>
      <p className="w-full text-sm text-bark-500" aria-live="polite">
        {sync.isError ? 'The sync didn’t go through. Try again in a moment.' : ''}
        {sync.isSuccess && !sync.data.fetch_error ? 'Sync finished.' : ''}
        {sync.data?.fetch_error ? `Gmail: ${sync.data.fetch_error}` : ''}
      </p>
    </>
  )
}

function ForwardingLink({ primary }: { primary: boolean }) {
  return (
    <Link to="/settings?tab=email" className={primary ? 'btn-honey' : 'btn-ghost'}>
      <Icon name="send" size={15} />
      Set up forwarding
    </Link>
  )
}

function GmailDocs() {
  return (
    <a href={GMAIL_DOCS} target="_blank" rel="noreferrer" className="btn-ghost">
      How to connect Gmail
      <Icon name="external" size={14} />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  )
}

/**
 * The email step offers only the way in that works on this server (item.action, from
 * services/preferences._email_step). An older API without it gets every option.
 */
export function EmailActions({ item }: { item: OnboardingItem }) {
  const open = !item.done
  switch (item.action) {
    case 'sync':
      return <SyncNow primary={open} />
    case 'forwarding':
      return (
        <>
          <ForwardingLink primary={open} />
          {open && <CheckAgain />}
        </>
      )
    case 'connect':
      return (
        <>
          <GmailDocs />
          <CheckAgain />
        </>
      )
    default:
      return (
        <>
          <SyncNow primary={false} />
          <ForwardingLink primary={false} />
          <GmailDocs />
        </>
      )
  }
}

/**
 * The email step on the hosted app: the user's own forwarding address and the Gmail or
 * Outlook steps, right here. Never the self-hosting advice (connect Gmail, read the docs):
 * a customer can't change the server's .env.
 *
 * GET /forwarding polls while it waits for the first email. When one lands, the checklist
 * is read again so the step ticks without a reload.
 */
export function HostedEmailActions({ item }: { item: OnboardingItem }) {
  const forwarding = useForwarding()
  const billing = useBilling().data
  const { refetch: refetchOnboarding } = useOnboarding()
  const [checked, setChecked] = useState(false)
  const arrived = forwarding.data?.last_email_at ?? null
  useEffect(() => {
    if (arrived && !item.done) void refetchOnboarding()
  }, [arrived, item.done, refetchOnboarding])

  // Free plan: start the free days first, then the address and the steps appear here.
  if (billing && emailIsOff(billing) && !item.done)
    return <EmailOff billing={billing} boxed={false} />
  if (forwarding.isPending) {
    return (
      <div className="w-full space-y-3" aria-busy="true" aria-label="Loading your address">
        <div className="h-11 animate-pulse rounded-control bg-birch-200/70 motion-reduce:animate-none" />
        <div className="h-24 animate-pulse rounded-control bg-birch-200/50 motion-reduce:animate-none" />
      </div>
    )
  }
  if (forwarding.isError) {
    return (
      <p role="alert" className="w-full rounded-control bg-berry-50 px-4 py-3 text-sm text-berry">
        Couldn’t load your forwarding address.{' '}
        <button
          type="button"
          className="font-semibold underline underline-offset-2"
          onClick={() => void forwarding.refetch()}
        >
          Try again
        </button>
      </p>
    )
  }
  const { data } = forwarding
  if (!data.enabled || !data.address) {
    return (
      <>
        <button
          type="button"
          className="btn-soft"
          aria-disabled={forwarding.isFetching}
          onClick={() => {
            if (forwarding.isFetching) return
            setChecked(true)
            void forwarding.refetch()
            void refetchOnboarding()
          }}
        >
          <Icon
            name="refresh"
            size={15}
            className={forwarding.isFetching ? 'animate-spin motion-reduce:animate-none' : ''}
          />
          {forwarding.isFetching ? 'Checking…' : 'Check again'}
        </button>
        <p className="w-full text-sm text-bark-500" role="status">
          {checked && !forwarding.isFetching ? 'Checked just now: not ready yet.' : ''}
        </p>
      </>
    )
  }
  return (
    <div className="w-full space-y-6">
      <AddressRow address={data.address} />
      <ForwardingGuide data={data} address={data.address} />
    </div>
  )
}

export function AiActions({ item }: { item: OnboardingItem }) {
  const test = useAiTest()
  return (
    <>
      <button
        type="button"
        className={test.data?.state === 'ok' ? 'btn-soft' : 'btn-honey'}
        aria-disabled={test.isPending}
        onClick={() => {
          if (!test.isPending) test.mutate()
        }}
      >
        <Icon
          name={test.isPending ? 'loader' : 'sparkle'}
          size={15}
          className={test.isPending ? 'animate-spin motion-reduce:animate-none' : ''}
        />
        {test.isPending ? 'Testing…' : item.done ? 'Test AI' : 'Try a test call'}
      </button>
      <p
        className={`w-full text-sm ${test.data?.state === 'error' ? 'text-berry' : 'text-bark-500'}`}
        aria-live="polite"
      >
        {test.data ? `${test.data.message}${test.data.fix ? ` ${test.data.fix}` : ''}` : ''}
        {test.isError ? 'The test didn’t reach the server. Is the API running?' : ''}
      </p>
    </>
  )
}

export function ApplicationActions() {
  return (
    <div className="w-full">
      <NotionImport />
      <Link to="/applications/new" className="btn-ghost mt-3 -ml-4">
        <Icon name="plus" size={15} />
        Or add one by hand
      </Link>
    </div>
  )
}

export function GoalForm({ current }: { current: number }) {
  const update = useUpdatePreferences()
  const [goal, setGoal] = useState(String(current))
  // A goal saved elsewhere (Settings, another tab) refills the field. Done during render,
  // not with a `key` remount: a remount would also wipe "Saved", since saving changes it too.
  const [shown, setShown] = useState(current)
  if (current !== shown) {
    setShown(current)
    setGoal(String(current))
  }
  const inputId = useId()
  const errorId = useId()
  const value = Number(goal)
  const invalid = !Number.isInteger(value) || value < 1 || value > 200
  // While the box is empty or out of range, the picture keeps the last good number.
  const [pictured, setPictured] = useState(current)
  if (!invalid && value !== pictured) setPictured(value)

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (!invalid && !update.isPending) update.mutate({ weekly_goal: value })
  }

  return (
    <form onSubmit={save} className="w-full">
      <div className="mb-6 border-b border-birch-200 pb-6">
        <GoalWeek goal={pictured} />
      </div>
      <label htmlFor={inputId} className="block text-sm font-semibold text-bark-700">
        Applications a week
      </label>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input
          id={inputId}
          type="number"
          inputMode="numeric"
          min={1}
          max={200}
          value={goal}
          onChange={(event) => setGoal(event.target.value)}
          aria-invalid={invalid}
          aria-describedby={invalid ? errorId : undefined}
          className="field w-24 text-center font-display text-lg font-bold tabular-nums"
        />
        <div role="group" aria-label="Common goals" className="flex gap-1">
          {GOAL_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className="btn-ghost tabular-nums aria-pressed:bg-honey-50 aria-pressed:text-bark aria-pressed:ring-1 aria-pressed:ring-honey"
              aria-pressed={value === preset}
              onClick={() => setGoal(String(preset))}
            >
              {preset}
            </button>
          ))}
        </div>
        <button type="submit" className="btn-honey" aria-disabled={invalid || update.isPending}>
          {update.isPending ? 'Saving…' : 'Save goal'}
        </button>
      </div>
      {invalid && (
        <p id={errorId} className="field-error mt-2">
          Pick a whole number from 1 to 200.
        </p>
      )}
      <p className="mt-2 text-sm text-pine" aria-live="polite">
        {update.isSuccess ? `Saved: ${value} a week.` : ''}
      </p>
      {update.isError && (
        <p role="alert" className="field-error mt-2">
          The goal wasn’t saved. Try again in a moment.
        </p>
      )}
    </form>
  )
}
