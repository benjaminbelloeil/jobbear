import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import Icon, { type IconName } from '../../components/Icon'
import ErrorPanel from '../../components/states/ErrorPanel'
import { SettingsTabSkeleton } from '../../components/states/skeletons'
import { useAiTest, useSystemStatus } from '../../hooks/useSystemStatus'
import type { CheckState, StatusCheck } from '../../types'

// Each state has a word as well as a color, so it reads without color too.
const STATE: Record<CheckState, { icon: IconName; word: string; badge: string; block: string }> = {
  ok: {
    icon: 'check',
    word: 'Working',
    badge: 'bg-pine-50 text-pine-700',
    block: 'bg-pine-200 text-bark',
  },
  warning: {
    icon: 'alert',
    word: 'Needs a look',
    badge: 'bg-honey-50 text-honey-800',
    block: 'bg-honey text-bark',
  },
  error: {
    icon: 'x',
    word: 'Broken',
    badge: 'bg-berry-50 text-berry',
    block: 'bg-berry text-white',
  },
  off: {
    icon: 'clock',
    word: 'Off',
    badge: 'bg-ash-50 text-bark-500',
    block: 'bg-birch/10 text-birch-300',
  },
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

/** The checks in the order an email travels, so a break is easy to place. */
const GROUPS: { title: string; detail: string; ids: string[] }[] = [
  {
    title: 'Getting your email',
    detail: 'From your inbox to JobBear',
    ids: ['email', 'last_email', 'last_sync', 'scheduler'],
  },
  { title: 'Sorting it', detail: 'What the AI does with it', ids: ['ai', 'review'] },
  {
    title: 'Running JobBear',
    detail: 'What everything else needs',
    ids: ['database', 'payments'],
  },
]

/** Every check at a glance: one block each, colored and marked by its state. */
function Board({ checks }: { checks: StatusCheck[] }) {
  return (
    <ul className="mt-7 grid grid-cols-4 gap-x-1.5 gap-y-4 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none">
      {checks.map((check) => (
        <li key={check.id} className="min-w-0">
          <span
            className={`grid h-11 place-items-center rounded-[5px] ${STATE[check.state].block}`}
            title={STATE[check.state].word}
          >
            <Icon name={STATE[check.state].icon} size={17} />
          </span>
          <span aria-hidden className="mt-2 block text-xs leading-snug text-birch-300">
            {check.label}
          </span>
        </li>
      ))}
    </ul>
  )
}

function CheckRow({ check }: { check: StatusCheck }) {
  const look = STATE[check.state]
  return (
    <li className="flex gap-3 py-4">
      <span
        aria-hidden
        className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full ${look.badge}`}
      >
        <Icon name={look.icon} size={13} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h3 className="font-sans text-sm font-semibold">{check.label}</h3>
          <span className="text-xs font-medium text-bark-500">{look.word}</span>
        </div>
        <p className="mt-0.5 max-w-[65ch] text-sm leading-relaxed break-words text-bark-700">
          {check.message}
        </p>
        {check.fix && (
          <p className="mt-2 max-w-[65ch] text-sm leading-relaxed break-words text-bark-700">
            <span className="font-semibold text-bark">How to fix: </span>
            <span>{check.fix}</span>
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
  // What needs you comes first; the rest is grouped by the job it does.
  const needsYou = checks.filter((check) => check.state === 'error' || check.state === 'warning')
  const fine = checks.filter((check) => !needsYou.includes(check))
  const known = GROUPS.flatMap((group) => group.ids)
  const place = (check: StatusCheck) =>
    known.includes(check.id) ? known.indexOf(check.id) : known.length
  const inOrder = [...checks].sort((a, b) => place(a) - place(b))
  const groups = GROUPS.map((group, i) => ({
    ...group,
    // A check this page doesn't know yet still shows, in the last group.
    checks: fine.filter(
      (check) =>
        group.ids.includes(check.id) || (i === GROUPS.length - 1 && !known.includes(check.id)),
    ),
  })).filter((group) => group.checks.length > 0)

  return (
    <div className="space-y-6">
      <section
        aria-labelledby="status-title"
        className="rounded-panel bg-bark p-6 text-birch-50 sm:p-7"
      >
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div>
            <h2
              id="status-title"
              className="text-2xl font-bold tracking-tight text-balance sm:text-3xl"
            >
              {overall.text}
            </h2>
            <p className="mt-2 text-sm text-birch-300">
              {overall.detail} Checked {checkedAgo}.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-outline-light"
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

        <Board checks={inOrder} />
      </section>

      {/* Announces the test's outcome to screen readers; the row itself updates visually. */}
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {aiTest.data ? `AI test: ${aiTest.data.message}` : ''}
      </p>
      {status.isError && (
        <p role="alert" className="rounded-control bg-berry-50 px-4 py-3 text-sm text-berry">
          Checking again failed, so these are the last results. Is the API running?
        </p>
      )}
      {aiTest.isError && (
        <p role="alert" className="rounded-control bg-berry-50 px-4 py-3 text-sm text-berry">
          The AI test couldn’t reach the server. Check that the API is running, then try again.
        </p>
      )}

      {needsYou.length > 0 && (
        <section aria-labelledby="needs-title" className="panel p-5 pb-1 sm:p-6 sm:pb-2">
          <h2 id="needs-title" className="text-lg font-bold tracking-tight">
            Needs you
          </h2>
          <ul className="mt-1 divide-y divide-birch-200">
            {needsYou.map((check) => (
              <CheckRow key={check.id} check={check} />
            ))}
          </ul>
        </section>
      )}

      {groups.length > 0 && (
        <div className="grid panel max-lg:divide-y max-lg:divide-birch-200 lg:auto-cols-fr lg:grid-flow-col lg:divide-x lg:divide-birch-200">
          {groups.map((group) => (
            <section key={group.title} className="min-w-0 p-5 pb-1 sm:p-6 sm:pb-2">
              <h2 className="text-lg font-bold tracking-tight">{group.title}</h2>
              <p className="mt-0.5 text-sm text-bark-500">{group.detail}</p>
              <ul className="mt-2 divide-y divide-birch-200">
                {group.checks.map((check) => (
                  <CheckRow key={check.id} check={check} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <p className="text-sm text-bark-500">
        Setting JobBear up for the first time, or after a change?{' '}
        <Link to="/welcome" className="font-semibold text-bark underline underline-offset-4">
          Open the setup checklist
        </Link>
      </p>
    </div>
  )
}
