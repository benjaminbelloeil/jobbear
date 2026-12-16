import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import Icon, { type IconName } from '../../components/Icon'
import ErrorPanel from '../../components/states/ErrorPanel'
import { SettingsTabSkeleton } from '../../components/states/skeletons'
import { useAiTest, useSystemStatus } from '../../hooks/useSystemStatus'
import type { CheckState, StatusCheck } from '../../types'

// Each state has a word as well as a color, so it reads without color too.
const STATE: Record<CheckState, { icon: IconName; word: string; badge: string }> = {
  ok: { icon: 'check', word: 'Working', badge: 'bg-pine-50 text-pine-700' },
  warning: { icon: 'alert', word: 'Needs a look', badge: 'bg-honey-50 text-honey-800' },
  error: { icon: 'x', word: 'Broken', badge: 'bg-berry-50 text-berry' },
  off: { icon: 'clock', word: 'Off', badge: 'bg-ash-50 text-bark-500' },
}

/** One sentence for the whole page: the worst state wins. */
function summary(checks: StatusCheck[]) {
  const broken = checks.filter((check) => check.state === 'error').length
  const looks = checks.filter((check) => check.state === 'warning').length
  if (broken) {
    return {
      state: 'error' as const,
      text: `${broken} ${broken === 1 ? 'thing is' : 'things are'} broken`,
      detail: 'Each one says how to fix it below.',
    }
  }
  if (looks) {
    return {
      state: 'warning' as const,
      text: 'Working, with something to look at',
      detail: `${looks} ${looks === 1 ? 'item needs' : 'items need'} your attention.`,
    }
  }
  return { state: 'ok' as const, text: 'Everything is working', detail: 'Nothing needs you.' }
}

/** "just now", "3 minutes ago": re-rendered every 30 s so it doesn't go stale on screen. */
function useAgo(iso: string | undefined) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])
  if (!iso) return ''
  const minutes = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000))
  if (minutes < 1) return 'just now'
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`
}

function StateBadge({ state }: { state: CheckState }) {
  const look = STATE[state]
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${look.badge}`}
    >
      <Icon name={look.icon} size={13} />
      {look.word}
    </span>
  )
}

function CheckRow({ check }: { check: StatusCheck }) {
  return (
    <li className="grid gap-x-6 gap-y-2 py-4 sm:grid-cols-[9rem_1fr]">
      <div className="sm:pt-0.5">
        <StateBadge state={check.state} />
      </div>
      <div className="min-w-0">
        <h3 className="font-semibold text-bark">{check.label}</h3>
        <p className="mt-0.5 max-w-[65ch] text-sm leading-relaxed break-words text-bark-700">
          {check.message}
        </p>
        {check.fix && (
          <p className="mt-2 max-w-[65ch] text-sm leading-relaxed break-words text-bark-500">
            <span className="font-semibold text-bark-700">How to fix: </span>
            {check.fix}
          </p>
        )}
      </div>
    </li>
  )
}

export default function StatusSettings() {
  const status = useSystemStatus()
  const aiTest = useAiTest()
  const checkedAgo = useAgo(status.data?.checked_at)

  if (status.isPending) return <SettingsTabSkeleton tab="status" />
  // Only a first load that failed replaces the page; a failed refresh keeps the last result.
  if (status.isError && !status.data) {
    return (
      <ErrorPanel
        error={status.error}
        what="the status checks"
        onRetry={() => void status.refetch()}
        compact
      />
    )
  }

  // After "Test AI", show its answer in the AI row instead of the key-only check.
  const checks = status.data.checks.map((check) =>
    check.id === 'ai' && aiTest.data ? aiTest.data : check,
  )
  const overall = summary(checks)

  return (
    <section aria-labelledby="status-title" className="max-w-4xl panel p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-birch-200 pb-5">
        <div className="flex items-start gap-3">
          <span
            className={`grid h-10 w-10 shrink-0 place-items-center rounded-control ${STATE[overall.state].badge}`}
          >
            <Icon name={STATE[overall.state].icon} size={20} />
          </span>
          <div>
            <h2 id="status-title" className="text-lg font-bold tracking-tight text-balance">
              {overall.text}
            </h2>
            <p className="mt-0.5 text-sm text-bark-500">
              {overall.detail} Checked {checkedAgo}.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-soft"
            // aria-disabled, not disabled: a disabled button drops keyboard focus mid-check.
            aria-disabled={status.isFetching}
            onClick={() => {
              if (status.isFetching) return
              // A fresh check replaces an older AI test result in the AI row.
              aiTest.reset()
              void status.refetch()
            }}
          >
            <Icon
              name="refresh"
              size={15}
              className={status.isFetching ? 'animate-spin motion-reduce:animate-none' : ''}
            />
            {status.isFetching ? 'Checking…' : 'Check again'}
          </button>
          <button
            type="button"
            className="btn-honey"
            aria-disabled={aiTest.isPending}
            onClick={() => {
              if (!aiTest.isPending) aiTest.mutate()
            }}
          >
            <Icon
              name={aiTest.isPending ? 'loader' : 'sparkle'}
              size={15}
              className={aiTest.isPending ? 'animate-spin motion-reduce:animate-none' : ''}
            />
            {aiTest.isPending ? 'Testing AI…' : 'Test AI'}
          </button>
        </div>
      </div>

      {/* Announces the test's outcome to screen readers; the row itself updates visually. */}
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {aiTest.data ? `AI test: ${aiTest.data.message}` : ''}
      </p>
      {status.isError && (
        <p role="alert" className="mt-4 rounded-control bg-berry-50 px-4 py-3 text-sm text-berry">
          Checking again failed, so these are the last results. Is the API running?
        </p>
      )}
      {aiTest.isError && (
        <p role="alert" className="mt-4 rounded-control bg-berry-50 px-4 py-3 text-sm text-berry">
          The AI test couldn’t reach the server. Check that the API is running, then try again.
        </p>
      )}

      <ul className="divide-y divide-birch-200">
        {checks.map((check) => (
          <CheckRow key={check.id} check={check} />
        ))}
      </ul>

      <p className="mt-2 border-t border-birch-200 pt-5 text-sm text-bark-500">
        Setting JobBear up for the first time, or after a change?{' '}
        <Link to="/welcome" className="font-semibold text-bark underline underline-offset-4">
          Open the setup checklist
        </Link>
      </p>
    </section>
  )
}
