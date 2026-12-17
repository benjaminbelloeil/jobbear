import { type FormEvent, type ReactNode, useId, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import BearMark from '../components/BearMark'
import Icon from '../components/Icon'
import NotionImport from '../components/NotionImport'
import ErrorPanel from '../components/states/ErrorPanel'
import { useSyncEmails } from '../hooks/useMutations'
import { useOnboarding, usePreferences, useUpdatePreferences } from '../hooks/usePreferences'
import { useAiTest } from '../hooks/useSystemStatus'
import type { OnboardingItem } from '../types'

const GOAL_PRESETS = [10, 20, 35] as const
const SETUP_DOCS =
  'https://github.com/benjaminbelloeil/jobbear/blob/main/docs/self-hosting.md#3-connect-gmail'

/** A filled check when done, an empty dashed ring when not; the heading says it in words. */
function Tick({ done }: { done: boolean }) {
  return done ? (
    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-pine text-birch-50">
      <Icon name="check" size={16} />
    </span>
  ) : (
    <span
      aria-hidden
      className="h-8 w-8 shrink-0 rounded-full border-2 border-dashed border-bark-400"
    />
  )
}

function Step({ item, children }: { item: OnboardingItem; children?: ReactNode }) {
  return (
    <li className="flex gap-4 py-6">
      <Tick done={item.done} />
      <div className="min-w-0 flex-1">
        <h2 className="font-display text-lg font-bold tracking-tight">
          {item.label} <span className="sr-only">{item.done ? '(done)' : '(to do)'}</span>
        </h2>
        <p className="mt-0.5 max-w-[65ch] text-sm leading-relaxed break-words text-bark-700">
          {item.detail}
        </p>
        {children && <div className="mt-4 flex flex-wrap items-center gap-2">{children}</div>}
      </div>
    </li>
  )
}

function EmailActions() {
  const sync = useSyncEmails()
  return (
    <>
      <button
        type="button"
        className="btn-soft"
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
      <Link to="/settings?tab=email" className="btn-ghost">
        <Icon name="send" size={15} />
        Set up forwarding
      </Link>
      <a href={SETUP_DOCS} target="_blank" rel="noreferrer" className="btn-ghost">
        How to connect Gmail
        <Icon name="external" size={14} />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
      <p className="w-full text-sm text-bark-500" aria-live="polite">
        {sync.isError ? 'The sync didn’t go through. Is the API running?' : ''}
        {sync.isSuccess && !sync.data.fetch_error ? 'Sync finished.' : ''}
        {sync.data?.fetch_error ? `Gmail: ${sync.data.fetch_error}` : ''}
      </p>
    </>
  )
}

function AiActions() {
  const test = useAiTest()
  return (
    <>
      <button
        type="button"
        className="btn-soft"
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
        {test.isPending ? 'Testing…' : 'Test AI'}
      </button>
      <p className="w-full text-sm text-bark-500" aria-live="polite">
        {test.data?.message ?? ''}
        {test.isError ? 'The test didn’t reach the server. Is the API running?' : ''}
      </p>
    </>
  )
}

function GoalForm({ current }: { current: number }) {
  const update = useUpdatePreferences()
  const [goal, setGoal] = useState(String(current))
  const inputId = useId()
  const errorId = useId()
  const value = Number(goal)
  const invalid = !Number.isInteger(value) || value < 1 || value > 200

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (!invalid && !update.isPending) update.mutate({ weekly_goal: value })
  }

  return (
    <form onSubmit={save} className="flex w-full flex-wrap items-end gap-2">
      <div>
        <label htmlFor={inputId} className="block text-sm font-semibold text-bark-700">
          Applications a week
        </label>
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
          className="mt-1.5 field w-28 tabular-nums"
        />
      </div>
      {GOAL_PRESETS.map((preset) => (
        <button
          key={preset}
          type="button"
          className="btn-ghost tabular-nums"
          aria-pressed={value === preset}
          onClick={() => setGoal(String(preset))}
        >
          {preset}
        </button>
      ))}
      <button type="submit" className="btn-primary" aria-disabled={invalid || update.isPending}>
        {update.isPending ? 'Saving…' : 'Save goal'}
      </button>
      {invalid && (
        <span id={errorId} className="field-error w-full">
          Pick a whole number from 1 to 200.
        </span>
      )}
      <span className="sr-only" aria-live="polite">
        {update.isSuccess ? `Goal saved: ${value} a week.` : ''}
      </span>
      {update.isError && (
        <span role="alert" className="field-error w-full">
          The goal wasn’t saved. Check the API is running, then try again.
        </span>
      )}
    </form>
  )
}

/**
 * First-run setup (/welcome). The checklist is the page: each step ticks itself from real
 * state on the server and carries its own action. Finishing or skipping saves
 * onboarding_completed on the server, so OnboardingGate stops sending the user here.
 */
export default function Welcome() {
  const onboarding = useOnboarding()
  const preferences = usePreferences()
  const finish = useUpdatePreferences()
  const navigate = useNavigate()

  const items = onboarding.data?.items ?? []
  const allDone = items.length > 0 && items.every((item) => item.done)
  const remaining = items.filter((item) => !item.done).length
  const byId = (id: OnboardingItem['id']) => items.find((item) => item.id === id)
  const email = byId('email')
  const ai = byId('ai')
  const applications = byId('applications')
  const goal = byId('goal')

  const complete = () => {
    if (finish.isPending) return
    finish.mutate(
      { onboarding_completed: true },
      { onSuccess: () => navigate('/dashboard', { replace: true }) },
    )
  }

  return (
    <div className="min-h-dvh bg-birch">
      <header className="mx-auto flex max-w-3xl items-center gap-3 px-5 pt-8 sm:px-8">
        <span className="grid h-10 w-10 place-items-center rounded-full bg-birch-50 ring-1 ring-birch-200">
          <BearMark size={30} />
        </span>
        <span className="font-display text-lg font-bold">JobBear</span>
      </header>

      <main className="mx-auto max-w-3xl px-5 pt-10 pb-16 sm:px-8">
        <h1 className="font-display text-4xl font-extrabold tracking-tight text-balance sm:text-5xl">
          Let’s get JobBear ready
        </h1>
        <p className="mt-3 max-w-[60ch] text-lg leading-relaxed text-bark-700">
          A few minutes. Each step ticks itself once it’s really done: an email has arrived,
          applications are in, a goal is saved.
        </p>

        <section aria-label="Setup checklist" className="mt-10 panel px-5 sm:px-7">
          {onboarding.isPending && (
            <p className="py-10 text-center text-sm text-bark-500">Checking your setup…</p>
          )}
          {onboarding.isError && (
            <div className="py-6">
              <ErrorPanel
                error={onboarding.error}
                what="your setup checklist"
                onRetry={() => void onboarding.refetch()}
                compact
              />
            </div>
          )}
          {onboarding.data && (
            <ol className="divide-y divide-birch-200">
              {email && (
                <Step item={email}>
                  <EmailActions />
                </Step>
              )}
              {ai && (
                <Step item={ai}>
                  <AiActions />
                </Step>
              )}
              {applications && (
                <Step item={applications}>
                  <NotionImport />
                  <Link to="/applications/new" className="btn-ghost">
                    <Icon name="plus" size={15} />
                    Or add one by hand
                  </Link>
                </Step>
              )}
              {goal && (
                <Step item={goal}>
                  {preferences.data && (
                    // key: a goal changed elsewhere (Settings, another tab) resets the field.
                    <GoalForm
                      key={preferences.data.weekly_goal}
                      current={preferences.data.weekly_goal}
                    />
                  )}
                </Step>
              )}
            </ol>
          )}
        </section>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm text-bark-500" aria-live="polite">
            {onboarding.data &&
              (allDone
                ? 'All set.'
                : `${remaining} ${remaining === 1 ? 'step' : 'steps'} left. You can finish them later from Settings.`)}
          </p>
          <button
            type="button"
            className={allDone ? 'btn-honey' : 'btn-soft'}
            aria-disabled={finish.isPending}
            onClick={complete}
          >
            {allDone ? 'Finish setup' : 'Skip for now'}
            <Icon name="arrowRight" size={16} />
          </button>
        </div>
        {finish.isError && (
          <p role="alert" className="mt-3 text-right text-sm text-berry">
            That didn’t save. Check the API is running, then try again.
          </p>
        )}
      </main>
    </div>
  )
}
