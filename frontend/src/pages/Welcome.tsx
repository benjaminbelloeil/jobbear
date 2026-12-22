import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { type ReactNode, useEffect, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'

import BearCharacter, { type BearMood } from '../components/BearCharacter'
import BearMark from '../components/BearMark'
import Icon, { type IconName } from '../components/Icon'
import ErrorPanel from '../components/states/ErrorPanel'
import {
  AiActions,
  ApplicationActions,
  EmailActions,
  GoalForm,
  HostedEmailActions,
} from '../components/welcome/StepActions'
import { countWord, detailFor, type TaskId, tasksFor } from '../components/welcome/steps'
import { useIsHosted } from '../hooks/useBilling'
import { useOnboarding, usePreferences, useUpdatePreferences } from '../hooks/usePreferences'
import type { OnboardingItem } from '../types'

type ScreenId = 'hello' | TaskId | 'ready'
type Items = Map<TaskId, OnboardingItem>

const COPY: Record<TaskId, { short: string; title: string; lead: string; icon: IconName }> = {
  email: {
    short: 'Email',
    title: 'Bring in your job emails',
    lead: 'JobBear reads the replies to your applications and moves each one along: rejections, interviews, offers. First it needs a way to see them.',
    icon: 'mail',
  },
  ai: {
    short: 'AI',
    title: 'Let the AI sort them',
    lead: 'A model reads each job email and decides what it means. One test call shows it works before your real emails arrive.',
    icon: 'sparkle',
  },
  applications: {
    short: 'Applications',
    title: 'Add what you’ve applied to',
    lead: 'Bring your list over from Notion in one go, or start with one by hand. Replies get matched to these.',
    icon: 'applications',
  },
  goal: {
    short: 'Weekly goal',
    title: 'Pick a weekly pace',
    lead: 'How many applications a week feels doable? The dashboard draws it as a line, so you can see when you’re ahead.',
    icon: 'target',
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

/** What the bear says beside each screen. Flavour only: the page says everything in full. */
const BEAR_SAYS: Record<Exclude<ScreenId, 'ready'>, string> = {
  hello: 'A few minutes now, and no spreadsheet later.',
  email: 'I read the replies, so you don’t have to sort them.',
  ai: 'One test call and we both know the key works.',
  applications: 'Bring them all. I match every reply to one.',
  goal: 'Pick a pace you can keep. Steady beats a sprint.',
}

/** A filled check when done; an hourglass while it isn't. The text beside it says it in words. */
function Tick({ done }: { done: boolean }) {
  return done ? (
    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-pine text-birch-50">
      <Icon name="check" size={14} />
    </span>
  ) : (
    <span
      aria-hidden
      className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-honey-50 text-honey-800 ring-1 ring-honey/50 ring-inset"
    >
      <Icon name="hourglass" size={13} />
    </span>
  )
}

/** A step's dot on the trail: a check once done, honey where you are, its number otherwise. */
function Marker({ done, current, number }: { done: boolean; current: boolean; number: number }) {
  const base =
    'relative grid h-8 w-8 shrink-0 place-items-center rounded-full font-display text-sm font-bold tabular-nums transition-colors duration-300'
  if (done) {
    return (
      <span
        aria-hidden
        className={`${base} bg-pine-200 text-bark ${current ? 'ring-2 ring-honey' : ''}`}
      >
        <Icon name="check" size={15} />
      </span>
    )
  }
  if (current)
    return (
      <span aria-hidden className={`${base} bg-honey text-bark`}>
        {number}
      </span>
    )
  return (
    <span aria-hidden className={`${base} text-birch/70 ring-1 ring-birch/30 ring-inset`}>
      {number}
    </span>
  )
}

/** One short line for the rail. The server's AI sentence is an instruction, too long to fit. */
const railDetail = (item: OnboardingItem, hosted: boolean) =>
  item.id === 'ai' ? 'Key is set.' : detailFor(item, hosted)

/**
 * Desktop: the steps as a trail down the bark panel. The line between two dots fills in
 * once the step above it is done. Each row jumps to its screen and says where it stands.
 */
function StepRail({
  tasks,
  items,
  hosted,
  screen,
  go,
}: {
  tasks: TaskId[]
  items: Items
  hosted: boolean
  screen: ScreenId
  go: (to: ScreenId) => void
}) {
  const doneCount = tasks.filter((id) => items.get(id)?.done).length
  return (
    <nav aria-label="Setup steps">
      <p className="mb-2 px-3 text-sm text-birch/70">
        <span className="font-semibold text-birch-50 tabular-nums">{doneCount}</span> of{' '}
        {tasks.length} steps done
      </p>
      <ol>
        {tasks.map((id, index) => {
          const item = items.get(id)
          const done = item?.done ?? false
          const current = screen === id
          const last = index === tasks.length - 1
          return (
            <li key={id} className="relative">
              {!last && (
                <span
                  aria-hidden
                  className={`absolute top-12 -bottom-2 left-[calc(1.75rem-1px)] w-0.5 rounded-full transition-colors duration-500 ${
                    done ? 'bg-pine-200/60' : 'bg-birch/15'
                  }`}
                />
              )}
              <button
                type="button"
                onClick={() => go(id)}
                aria-current={current ? 'step' : undefined}
                className={`flex w-full items-center gap-3.5 rounded-control px-3 py-3 text-left transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-honey ${
                  current ? 'bg-birch/[0.08]' : 'hover:bg-birch/[0.04]'
                }`}
              >
                <Marker done={done} current={current} number={index + 1} />
                <span className="min-w-0 flex-1">
                  <span
                    className={`block font-display font-bold ${current ? 'text-birch-50' : 'text-birch/85'}`}
                  >
                    {COPY[id].short}
                  </span>
                  <span
                    className={`block truncate text-sm ${done ? 'text-pine-200' : 'text-birch/60'}`}
                  >
                    <span className="sr-only">{done ? 'Done: ' : ''}</span>
                    {done && item ? railDetail(item, hosted) : 'To do'}
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

/** Mobile: one segment per step under the header; done ones fill pine, the current one honey. */
function StepBar({ tasks, items, screen }: { tasks: TaskId[]; items: Items; screen: ScreenId }) {
  const index = tasks.indexOf(screen as TaskId)
  const done = tasks.filter((id) => items.get(id)?.done).length
  return (
    <div className="mt-4">
      <div className="flex gap-1.5" aria-hidden>
        {tasks.map((id) => (
          <span
            key={id}
            className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${
              screen === id ? 'bg-honey' : items.get(id)?.done ? 'bg-pine-200' : 'bg-birch/20'
            }`}
          />
        ))}
      </div>
      <p className="mt-2 text-xs text-birch/70">
        {index >= 0
          ? `Step ${index + 1} of ${tasks.length}: ${COPY[screen as TaskId].short}`
          : `${done} of ${tasks.length} done`}
      </p>
    </div>
  )
}

/**
 * The bear's line for this screen, in a speech bubble that changes with the step. Hidden on
 * short windows, where it would push the steps and "Finish later" off the panel.
 */
function BearSays({ line }: { line: string }) {
  const reduceMotion = useReducedMotion()
  return (
    <div
      aria-hidden
      className="mb-6 flex min-h-[4.5rem] items-end justify-center [@media(max-height:760px)]:hidden"
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.p
          key={line}
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.98 }}
          transition={{ duration: reduceMotion ? 0.12 : 0.32, ease: [0.16, 1, 0.3, 1] }}
          className="relative max-w-[16rem] rounded-2xl bg-birch-50 px-4 py-2.5 text-center text-sm leading-snug text-bark-700 shadow-[0_10px_24px_-12px_rgba(0,0,0,0.6)]"
        >
          {line}
          <span className="absolute -bottom-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rotate-45 rounded-[2px] bg-birch-50" />
        </motion.p>
      </AnimatePresence>
    </div>
  )
}

/** The top of a step's panel: where the task stands, from the server. */
function StatusStrip({ done, detail }: { done: boolean; detail: string }) {
  return (
    <div
      className={`flex items-start gap-3 border-b px-5 py-4 sm:px-6 ${
        done ? 'border-pine/15 bg-pine-50 text-pine-700' : 'border-birch-200 text-bark-700'
      }`}
    >
      <Tick done={done} />
      <p className="min-w-0 pt-0.5 text-sm leading-relaxed break-words">
        <span className="font-semibold">{done ? 'Done. ' : 'Not yet. '}</span>
        {detail}
      </p>
    </div>
  )
}

/** The raised surface a step's work happens on. */
function WorkPanel({ children }: { children: ReactNode }) {
  return (
    <div className="mt-8 overflow-hidden rounded-panel bg-birch-50 shadow-[0_1px_2px_rgba(42,31,25,0.05),0_16px_36px_-20px_rgba(42,31,25,0.22)] ring-1 ring-birch-200">
      {children}
    </div>
  )
}

function Hello({ tasks, hosted, start }: { tasks: TaskId[]; hosted: boolean; start: () => void }) {
  return (
    <>
      <p className="mt-5 max-w-[56ch] text-lg leading-relaxed text-bark-700">
        {countWord(tasks.length)} short steps, one screen each. Every step ticks itself once it’s
        really done, so you can skip any of them and come back later.
        {hosted && ' The AI that sorts your email is already included.'}
      </p>
      <WorkPanel>
        <ol className="divide-y divide-birch-200">
          {tasks.map((id, index) => (
            <li key={id} className="flex items-center gap-4 px-5 py-4 sm:px-6">
              <span
                aria-hidden
                className="grid h-10 w-10 shrink-0 place-items-center rounded-control bg-honey-50 text-honey-800"
              >
                <Icon name={COPY[id].icon} size={18} />
              </span>
              <span className="min-w-0 flex-1 font-medium text-bark">{COPY[id].title}</span>
              <span className="font-display text-sm font-bold text-bark-500 tabular-nums">
                <span className="sr-only">Step </span>
                {index + 1}
              </span>
            </li>
          ))}
        </ol>
      </WorkPanel>
      <button type="button" className="btn-honey mt-10 btn-lg" onClick={start}>
        Let’s start
        <Icon name="arrowRight" size={18} />
      </button>
    </>
  )
}

function Ready({
  tasks,
  items,
  hosted,
  go,
  finish,
  finishing,
}: {
  tasks: TaskId[]
  items: Items
  hosted: boolean
  go: (to: ScreenId) => void
  finish: () => void
  finishing: boolean
}) {
  const left = tasks.filter((id) => !items.get(id)?.done)
  return (
    <>
      <p className="mt-5 max-w-[56ch] text-lg leading-relaxed text-bark-700">
        {left.length === 0
          ? 'Everything is in place. JobBear takes it from here: new replies move your applications along on their own.'
          : `${left.length === 1 ? 'One step is' : `${left.length} steps are`} still open. They’ll keep ticking themselves when they’re done, and you can finish them from Settings.`}
      </p>
      <WorkPanel>
        <ul className="divide-y divide-birch-200">
          {tasks.map((id) => {
            const item = items.get(id)
            if (!item) return null
            return (
              <li key={id} className="flex items-center gap-3 px-5 py-4 sm:px-6">
                <Tick done={item.done} />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-bark">
                    {COPY[id].short}
                    <span className="sr-only">{item.done ? ' (done)' : ' (to do)'}</span>
                  </p>
                  <p className="truncate text-sm text-bark-500">{detailFor(item, hosted)}</p>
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
      </WorkPanel>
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
  screens,
  tasks,
  screen,
  done,
  go,
}: {
  screens: ScreenId[]
  tasks: TaskId[]
  screen: TaskId
  done: boolean
  go: (to: ScreenId) => void
}) {
  const index = screens.indexOf(screen)
  const back = screens[index - 1] ?? 'hello'
  const next = screens[index + 1] ?? 'ready'
  return (
    <div className="sticky bottom-0 -mx-5 mt-10 flex items-center gap-3 border-t border-birch-200 bg-birch/95 px-5 py-4 backdrop-blur-sm sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0 sm:backdrop-blur-none">
      <button type="button" className="btn-ghost -ml-3" onClick={() => go(back)}>
        <Icon name="chevronLeft" size={16} />
        Back
      </button>
      <span className="ml-auto hidden text-sm text-bark-500 tabular-nums sm:inline">
        {tasks.indexOf(screen) + 1} of {tasks.length}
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
 * First-run setup (/welcome), one step per screen: hello, the tasks, then a recap.
 *
 * Which tasks depends on where JobBear runs. On the hosted app (GET /billing says billing
 * is on) the AI is included, so its step is left out, and email comes in only through the
 * user's own forwarding address. A self-hoster gets every step, AI key included.
 *
 * The screen lives in the URL (?step=goal) so the browser's back button, a refresh and the
 * recap's "Go back" links all land on the right step. Each task ticks itself from real state
 * on the server (GET /onboarding); nothing here marks one done. Next always works, because
 * the email step can take hours. Finishing or "Finish later" saves onboarding_completed on
 * the server, so OnboardingGate stops sending the user here.
 */
export default function Welcome() {
  const onboarding = useOnboarding()
  const billing = useIsHosted()
  const { hosted } = billing
  const preferences = usePreferences()
  const finish = useUpdatePreferences()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const reduceMotion = useReducedMotion()
  const headingRef = useRef<HTMLHeadingElement>(null)

  const tasks = tasksFor(hosted)
  const screens: ScreenId[] = ['hello', ...tasks, 'ready']
  const requested = params.get('step')
  // A step this user doesn't have (?step=ai on the hosted app) opens the hello screen.
  const screen = screens.find((id) => id === requested) ?? 'hello'
  const items: Items = new Map((onboarding.data?.items ?? []).map((item) => [item.id, item]))
  const task = (tasks as ScreenId[]).includes(screen) ? (screen as TaskId) : null
  const taskItem = task ? items.get(task) : undefined
  const allDone = tasks.every((id) => items.get(id)?.done)
  // Wait for both answers: drawing the steps before we know where JobBear runs would
  // flash the AI step at a customer, then pull it away.
  const loaded = onboarding.data !== undefined && !billing.isPending && !billing.error
  const loadError = onboarding.error ?? billing.error

  // Tidy the address too, so a refresh or a copied link doesn't keep naming that step.
  const unknownStep = loaded && requested !== null && requested !== screen
  useEffect(() => {
    if (unknownStep) setParams({}, { replace: true })
  }, [unknownStep, setParams])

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

  const bearLine =
    screen === 'ready'
      ? allDone
        ? 'That’s everything. I’ll take it from here.'
        : 'Nothing’s lost. Open steps tick themselves later.'
      : BEAR_SAYS[screen]

  let body: ReactNode = null
  if (screen === 'hello')
    body = <Hello tasks={tasks} hosted={hosted} start={() => go(tasks[0] ?? 'ready')} />
  else if (screen === 'ready')
    body = (
      <Ready
        tasks={tasks}
        items={items}
        hosted={hosted}
        go={go}
        finish={complete}
        finishing={finish.isPending}
      />
    )
  else if (taskItem) {
    const hostedEmail = hosted && taskItem.id === 'email'
    // On the hosted app the forwarding guide shows where the setup stands itself (waiting,
    // Gmail's code, "forwarding works"), so the strip would only repeat it.
    const strip = !(hostedEmail && taskItem.action === 'forwarding')
    body = (
      <>
        <p className="mt-5 max-w-[56ch] text-lg leading-relaxed text-bark-700">
          {COPY[taskItem.id].lead}
        </p>
        <WorkPanel>
          {strip && <StatusStrip done={taskItem.done} detail={detailFor(taskItem, hosted)} />}
          <div className="flex flex-wrap items-center gap-2 px-5 py-5 sm:px-6">
            {taskItem.id === 'email' &&
              (hosted ? <HostedEmailActions item={taskItem} /> : <EmailActions item={taskItem} />)}
            {taskItem.id === 'ai' && <AiActions item={taskItem} />}
            {taskItem.id === 'applications' && <ApplicationActions />}
            {taskItem.id === 'goal' && preferences.data && (
              <GoalForm current={preferences.data.weekly_goal} />
            )}
          </div>
        </WorkPanel>
        <StepNav
          screens={screens}
          tasks={tasks}
          screen={taskItem.id}
          done={taskItem.done}
          go={go}
        />
      </>
    )
  } else if (task) {
    // An API that sent no item for this step: still let the user move on.
    body = <StepNav screens={screens} tasks={tasks} screen={task} done={false} go={go} />
  }

  return (
    <div className="min-h-dvh bg-birch lg:grid lg:grid-cols-[minmax(20rem,26rem)_1fr]">
      <aside className="bg-bark px-5 pt-6 pb-5 text-birch-50 sm:px-8 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:overflow-y-auto lg:px-8 lg:py-8">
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
          {loaded && <BearSays line={bearLine} />}
          <div className="relative [@media(max-height:620px)]:hidden">
            <BearCharacter mood={MOOD[screen]} size={170} outlined />
            <span
              aria-hidden
              className="absolute -bottom-2 left-1/2 h-4 w-36 -translate-x-1/2 rounded-[50%] bg-black/25 blur-[6px]"
            />
          </div>
        </div>

        <div className="flex items-end gap-4 lg:hidden">
          <div className="min-w-0 flex-1">
            {loaded && <StepBar tasks={tasks} items={items} screen={screen} />}
          </div>
          <BearCharacter mood={MOOD[screen]} size={56} outlined className="-mb-1 shrink-0" />
        </div>
        <div className="hidden lg:block">
          {loaded && (
            <StepRail tasks={tasks} items={items} hosted={hosted} screen={screen} go={go} />
          )}
          <button
            type="button"
            className="mt-5 rounded-control px-3 py-1 text-sm text-birch/60 transition-colors hover:text-birch-50 focus-visible:outline-2 focus-visible:outline-honey"
            aria-disabled={finish.isPending}
            onClick={complete}
          >
            {screen === 'ready' ? 'Finish setup' : 'Finish later'}
          </button>
        </div>
      </aside>

      <main className="mx-auto w-full max-w-2xl px-5 pt-10 pb-6 sm:px-10 lg:flex lg:min-h-dvh lg:flex-col lg:justify-center lg:py-16">
        {!loaded && !loadError && <p className="text-sm text-bark-500">Checking your setup…</p>}
        {loadError && (
          <ErrorPanel
            error={loadError}
            what="your setup steps"
            onRetry={() => {
              if (onboarding.error) void onboarding.refetch()
              if (billing.error) void billing.refetch()
            }}
            compact
          />
        )}
        {loaded && (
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
