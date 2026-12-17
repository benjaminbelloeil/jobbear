import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { type ReactNode, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'

import BearCharacter, { type BearMood } from '../components/BearCharacter'
import BearMark from '../components/BearMark'
import Icon from '../components/Icon'
import ErrorPanel from '../components/states/ErrorPanel'
import {
  AiActions,
  ApplicationActions,
  EmailActions,
  GoalForm,
} from '../components/welcome/StepActions'
import { useOnboarding, usePreferences, useUpdatePreferences } from '../hooks/usePreferences'
import type { OnboardingItem } from '../types'

type TaskId = OnboardingItem['id']
type ScreenId = 'hello' | TaskId | 'ready'

/** The order of the flow. Email comes first: it's the slowest to tick (it waits for mail). */
const TASKS: TaskId[] = ['email', 'ai', 'applications', 'goal']
const SCREENS: ScreenId[] = ['hello', ...TASKS, 'ready']

const COPY: Record<TaskId, { short: string; title: string; lead: string }> = {
  email: {
    short: 'Email',
    title: 'Bring in your job emails',
    lead: 'JobBear reads the replies to your applications and moves each one along: rejections, interviews, offers. First it needs a way to see them.',
  },
  ai: {
    short: 'AI',
    title: 'Let the AI sort them',
    lead: 'A model reads each job email and decides what it means. One test call shows it works before your real emails arrive.',
  },
  applications: {
    short: 'Applications',
    title: 'Add what you’ve applied to',
    lead: 'Bring your list over from Notion in one go, or start with one by hand. Replies get matched to these.',
  },
  goal: {
    short: 'Weekly goal',
    title: 'Pick a weekly pace',
    lead: 'How many applications a week feels doable? The dashboard draws it as a line, so you can see when you’re ahead.',
  },
}

const MOOD: Record<ScreenId, BearMood> = {
  hello: 'waving',
  email: 'reading',
  ai: 'idle',
  applications: 'reading',
  goal: 'idle',
  ready: 'waving',
}

const isScreen = (value: string | null): value is ScreenId =>
  value !== null && (SCREENS as string[]).includes(value)

/** A filled pine check when done; a dashed ring when not. The text beside it says it in words. */
function Tick({ done, current, onDark }: { done: boolean; current?: boolean; onDark?: boolean }) {
  if (done) {
    return (
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-pine text-birch-50 transition-colors duration-300">
        <Icon name="check" size={14} />
      </span>
    )
  }
  const ring = current
    ? 'border-solid border-honey'
    : onDark
      ? 'border-dashed border-birch/35'
      : 'border-dashed border-bark-400'
  return <span aria-hidden className={`h-7 w-7 shrink-0 rounded-full border-2 ${ring}`} />
}

/** Desktop: the four tasks down the bark panel. Each one jumps to its screen. */
function StepRail({
  items,
  screen,
  go,
}: {
  items: Map<TaskId, OnboardingItem>
  screen: ScreenId
  go: (to: ScreenId) => void
}) {
  return (
    <nav aria-label="Setup steps">
      <ol className="space-y-1">
        {TASKS.map((id) => {
          const done = items.get(id)?.done ?? false
          const current = screen === id
          return (
            <li key={id}>
              <button
                type="button"
                onClick={() => go(id)}
                aria-current={current ? 'step' : undefined}
                className={`flex w-full items-center gap-3 rounded-control px-3 py-2.5 text-left transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-honey ${
                  current ? 'bg-birch/10' : 'hover:bg-birch/5'
                }`}
              >
                <Tick done={done} current={current} onDark />
                <span
                  className={`min-w-0 flex-1 font-display font-bold ${current ? 'text-birch-50' : 'text-birch/80'}`}
                >
                  {COPY[id].short}
                </span>
                <span className={`text-xs ${done ? 'text-[#9CC7B6]' : 'text-birch/55'}`}>
                  {done ? 'Done' : 'To do'}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

/** Mobile: four segments under the header; done ones fill pine, the current one honey. */
function StepBar({ items, screen }: { items: Map<TaskId, OnboardingItem>; screen: ScreenId }) {
  const index = TASKS.indexOf(screen as TaskId)
  const done = TASKS.filter((id) => items.get(id)?.done).length
  return (
    <div className="mt-4">
      <div className="flex gap-1.5" aria-hidden>
        {TASKS.map((id) => (
          <span
            key={id}
            className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${
              screen === id ? 'bg-honey' : items.get(id)?.done ? 'bg-[#9CC7B6]' : 'bg-birch/20'
            }`}
          />
        ))}
      </div>
      <p className="mt-2 text-xs text-birch/70">
        {index >= 0 ? `Step ${index + 1} of ${TASKS.length}` : `${done} of ${TASKS.length} done`}
      </p>
    </div>
  )
}

/** Where the task stands, from the server: done with what's there, or what to do next. */
function StateLine({ item }: { item: OnboardingItem }) {
  return (
    <div
      className={`mt-8 flex items-start gap-3 rounded-control px-4 py-3.5 ${
        item.done ? 'bg-pine-50 text-pine-700' : 'bg-birch-50 text-bark-700 ring-1 ring-birch-200'
      }`}
    >
      <Tick done={item.done} />
      <p className="min-w-0 pt-0.5 text-sm leading-relaxed break-words">
        <span className="font-semibold">{item.done ? 'Done. ' : 'Not yet. '}</span>
        {item.detail}
      </p>
    </div>
  )
}

function Hello({ start }: { start: () => void }) {
  return (
    <>
      <p className="mt-5 max-w-[56ch] text-lg leading-relaxed text-bark-700">
        Four short steps, one screen each. Every step ticks itself once it’s really done, so you can
        skip any of them and come back later.
      </p>
      <ol className="mt-8 grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {TASKS.map((id, index) => (
          <li key={id} className="flex items-baseline gap-3">
            <span className="font-display text-sm font-bold text-honey-800 tabular-nums">
              {index + 1}
            </span>
            <span className="text-bark-700">{COPY[id].title}</span>
          </li>
        ))}
      </ol>
      <button type="button" className="btn-honey mt-10 btn-lg" onClick={start}>
        Let’s start
        <Icon name="arrowRight" size={18} />
      </button>
    </>
  )
}

function Ready({
  items,
  go,
  finish,
  finishing,
}: {
  items: Map<TaskId, OnboardingItem>
  go: (to: ScreenId) => void
  finish: () => void
  finishing: boolean
}) {
  const left = TASKS.filter((id) => !items.get(id)?.done)
  return (
    <>
      <p className="mt-5 max-w-[56ch] text-lg leading-relaxed text-bark-700">
        {left.length === 0
          ? 'Everything is in place. JobBear takes it from here: new replies move your applications along on their own.'
          : `${left.length === 1 ? 'One step is' : `${left.length} steps are`} still open. They’ll keep ticking themselves when they’re done, and you can finish them from Settings.`}
      </p>
      <ul className="mt-8 divide-y divide-birch-200 rounded-panel bg-birch-50 ring-1 ring-birch-200">
        {TASKS.map((id) => {
          const item = items.get(id)
          if (!item) return null
          return (
            <li key={id} className="flex items-center gap-3 px-4 py-3.5">
              <Tick done={item.done} />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-bark">
                  {COPY[id].short}
                  <span className="sr-only">{item.done ? ' (done)' : ' (to do)'}</span>
                </p>
                <p className="truncate text-sm text-bark-500">{item.detail}</p>
              </div>
              {!item.done && (
                <button type="button" className="btn-ghost shrink-0" onClick={() => go(id)}>
                  Go back <span className="sr-only">to {COPY[id].short}</span>
                </button>
              )}
            </li>
          )
        })}
      </ul>
      <button
        type="button"
        className="btn-honey mt-10 btn-lg"
        aria-disabled={finishing}
        onClick={finish}
      >
        {finishing ? 'Opening…' : 'Open my dashboard'}
        <Icon name="arrowRight" size={18} />
      </button>
    </>
  )
}

/** Back, where you are, and Next (which says "Skip for now" while the step isn't done). */
function StepNav({
  screen,
  done,
  go,
}: {
  screen: TaskId
  done: boolean
  go: (to: ScreenId) => void
}) {
  const index = SCREENS.indexOf(screen)
  const back = SCREENS[index - 1] ?? 'hello'
  const next = SCREENS[index + 1] ?? 'ready'
  return (
    <div className="sticky bottom-0 -mx-5 mt-12 flex items-center gap-3 border-t border-birch-200 bg-birch/95 px-5 py-4 backdrop-blur-sm sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0 sm:backdrop-blur-none">
      <button type="button" className="btn-ghost -ml-3" onClick={() => go(back)}>
        <Icon name="chevronLeft" size={16} />
        Back
      </button>
      <span className="ml-auto hidden text-sm text-bark-500 tabular-nums sm:inline">
        {TASKS.indexOf(screen) + 1} of {TASKS.length}
      </span>
      <button
        type="button"
        className={`ml-auto sm:ml-3 ${done ? 'btn-primary' : 'btn-soft'}`}
        onClick={() => go(next)}
      >
        {done ? (next === 'ready' ? 'Review' : 'Next') : 'Skip for now'}
        <Icon name="arrowRight" size={16} />
      </button>
    </div>
  )
}

/**
 * First-run setup (/welcome), one step per screen: hello, the four tasks, then a recap.
 *
 * The screen lives in the URL (?step=ai) so the browser's back button, a refresh and the
 * recap's "Go back" links all land on the right step. Each task ticks itself from real state
 * on the server (GET /onboarding); nothing here marks one done. Next always works, because
 * the email step can take hours. Finishing or "Finish later" saves onboarding_completed on
 * the server, so OnboardingGate stops sending the user here.
 */
export default function Welcome() {
  const onboarding = useOnboarding()
  const preferences = usePreferences()
  const finish = useUpdatePreferences()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const reduceMotion = useReducedMotion()
  const headingRef = useRef<HTMLHeadingElement>(null)

  const requested = params.get('step')
  const screen: ScreenId = isScreen(requested) ? requested : 'hello'
  const items = new Map((onboarding.data?.items ?? []).map((item) => [item.id, item]))
  const task = (TASKS as ScreenId[]).includes(screen) ? (screen as TaskId) : null
  const taskItem = task ? items.get(task) : undefined
  const allDone = TASKS.every((id) => items.get(id)?.done)

  const go = (to: ScreenId) => setParams(to === 'hello' ? {} : { step: to })

  // A new screen: once the old one has faded out, move focus to the new heading so a
  // screen reader announces it, and start at the top (a phone may have scrolled the last
  // step). Not in an effect on `screen`: with mode="wait" the old heading is still mounted
  // then, so focus would land on a node that is about to disappear.
  const arrive = () => {
    window.scrollTo({ top: 0 })
    headingRef.current?.focus({ preventScroll: true })
  }

  const complete = () => {
    if (finish.isPending) return
    finish.mutate(
      { onboarding_completed: true },
      { onSuccess: () => navigate('/dashboard', { replace: true }) },
    )
  }

  const title =
    screen === 'hello'
      ? 'Let’s get JobBear ready'
      : screen === 'ready'
        ? allDone
          ? 'You’re ready'
          : 'Nearly there'
        : COPY[screen].title

  let body: ReactNode = null
  if (screen === 'hello') body = <Hello start={() => go('email')} />
  else if (screen === 'ready')
    body = <Ready items={items} go={go} finish={complete} finishing={finish.isPending} />
  else if (taskItem) {
    body = (
      <>
        <p className="mt-5 max-w-[56ch] text-lg leading-relaxed text-bark-700">
          {COPY[taskItem.id].lead}
        </p>
        <StateLine item={taskItem} />
        <div className="mt-6 flex flex-wrap items-center gap-2">
          {taskItem.id === 'email' && <EmailActions item={taskItem} />}
          {taskItem.id === 'ai' && <AiActions item={taskItem} />}
          {taskItem.id === 'applications' && <ApplicationActions />}
          {taskItem.id === 'goal' && preferences.data && (
            <GoalForm current={preferences.data.weekly_goal} />
          )}
        </div>
        <StepNav screen={taskItem.id} done={taskItem.done} go={go} />
      </>
    )
  } else if (task) {
    // An API that sent no item for this step: still let the user move on.
    body = <StepNav screen={task} done={false} go={go} />
  }

  return (
    <div className="min-h-dvh bg-birch lg:grid lg:grid-cols-[minmax(20rem,26rem)_1fr]">
      <aside className="bg-bark px-5 pt-6 pb-5 text-birch-50 sm:px-8 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:px-8 lg:py-8">
        <div className="flex items-center gap-3">
          <BearMark size={30} />
          <span className="font-display text-lg font-bold">JobBear</span>
          {screen !== 'ready' && (
            <button
              type="button"
              className="ml-auto rounded-control px-2 py-1 text-sm text-birch/70 transition-colors hover:text-birch-50 focus-visible:outline-2 focus-visible:outline-honey lg:hidden"
              aria-disabled={finish.isPending}
              onClick={complete}
            >
              Finish later
            </button>
          )}
        </div>

        <div className="hidden flex-1 flex-col items-center justify-center lg:flex">
          <div className="relative">
            <BearCharacter mood={MOOD[screen]} size={190} outlined />
            <span
              aria-hidden
              className="absolute -bottom-2 left-1/2 h-4 w-40 -translate-x-1/2 rounded-[50%] bg-black/25 blur-[6px]"
            />
          </div>
        </div>

        <div className="flex items-end gap-4 lg:hidden">
          <div className="min-w-0 flex-1">
            <StepBar items={items} screen={screen} />
          </div>
          <BearCharacter mood={MOOD[screen]} size={56} outlined className="-mb-1 shrink-0" />
        </div>
        <div className="hidden lg:block">
          {onboarding.data && <StepRail items={items} screen={screen} go={go} />}
          <button
            type="button"
            className="mt-6 rounded-control px-3 py-1 text-sm text-birch/60 transition-colors hover:text-birch-50 focus-visible:outline-2 focus-visible:outline-honey"
            aria-disabled={finish.isPending}
            onClick={complete}
          >
            {screen === 'ready' ? 'Finish setup' : 'Finish later'}
          </button>
        </div>
      </aside>

      <main className="mx-auto w-full max-w-2xl px-5 pt-10 pb-6 sm:px-10 lg:flex lg:min-h-dvh lg:flex-col lg:justify-center lg:py-16">
        {onboarding.isPending && <p className="text-sm text-bark-500">Checking your setup…</p>}
        {onboarding.isError && (
          <ErrorPanel
            error={onboarding.error}
            what="your setup steps"
            onRetry={() => void onboarding.refetch()}
            compact
          />
        )}
        {onboarding.data && (
          <AnimatePresence mode="wait" initial={false} onExitComplete={arrive}>
            <motion.section
              key={screen}
              aria-labelledby="welcome-title"
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 14, filter: 'blur(6px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -8, filter: 'blur(4px)' }}
              transition={{ duration: reduceMotion ? 0.12 : 0.38, ease: [0.16, 1, 0.3, 1] }}
            >
              <h1
                id="welcome-title"
                ref={headingRef}
                tabIndex={-1}
                className="font-display text-4xl font-extrabold tracking-tight text-balance focus:outline-none sm:text-5xl"
              >
                {title}
              </h1>
              {body}
            </motion.section>
          </AnimatePresence>
        )}
        {finish.isError && (
          <p role="alert" className="mt-4 text-sm text-berry">
            That didn’t save. Check the API is running, then try again.
          </p>
        )}
      </main>
    </div>
  )
}
