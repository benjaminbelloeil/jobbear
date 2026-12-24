import { type ReactNode, useId, useState } from 'react'
import { siGmail } from 'simple-icons'

import { useCopy } from '../hooks/useCopy'
import { DEFAULT_KEYWORDS, parseKeywords } from '../lib/forwardingFilter'
import { ago } from '../lib/time'
import type { Forwarding } from '../types'
import ChipInput from './email/ChipInput'
import { type Provider, type Scope, type Step, stepsFor } from './email/forwardingSteps'
import ScreenSketch from './email/ScreenSketch'
import Icon from './Icon'
import OutlookMark from './OutlookMark'

const PROVIDERS: { id: Provider; label: string; detail: string; mark: ReactNode }[] = [
  {
    id: 'gmail',
    label: 'Gmail',
    detail: 'Personal or Workspace',
    mark: (
      <svg viewBox="0 0 24 24" width={20} height={20} aria-hidden>
        <path d={siGmail.path} fill={`#${siGmail.hex}`} />
      </svg>
    ),
  },
  {
    id: 'outlook',
    label: 'Outlook',
    detail: 'Hotmail, Live, Microsoft 365',
    mark: <OutlookMark />,
  },
  {
    id: 'other',
    label: 'Something else',
    detail: 'iCloud, Yahoo, Proton…',
    mark: <Icon name="globe" size={20} className="text-bark-500" />,
  },
]

/** Waiting for something to arrive: a quiet pulse, so it's clear the page is watching. */
function Watching({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="flex items-center gap-3 text-sm text-bark-700">
      <span aria-hidden className="relative grid h-2.5 w-2.5 shrink-0 place-items-center">
        <span className="absolute h-2.5 w-2.5 animate-ping rounded-full bg-honey/60 motion-reduce:hidden" />
        <span className="h-2 w-2 rounded-full bg-honey-600" />
      </span>
      {children}
    </p>
  )
}

function Arrived({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="flex items-center gap-2.5 text-sm font-semibold text-pine-700">
      <Icon name="check" size={17} className="shrink-0" />
      {children}
    </p>
  )
}

/** What a watching step has seen so far, worked out from GET /forwarding. */
function LiveStatus({ kind, data }: { kind: 'confirm' | 'arrival'; data: Forwarding }) {
  if (kind === 'arrival')
    return data.last_email_at ? (
      <Arrived>It works. Newest email arrived {ago(data.last_email_at)}.</Arrived>
    ) : (
      <Watching>Watching for your first email. This updates by itself.</Watching>
    )
  if (data.confirmation) {
    const { code, link } = data.confirmation
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <a href={link} target="_blank" rel="noreferrer noopener" className="btn-honey">
          Confirm in Gmail
          <Icon name="external" size={14} />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
        {code && (
          <p className="text-sm text-bark-700">
            or enter code{' '}
            <span className="font-mono font-semibold text-bark tabular-nums">{code}</span>
          </p>
        )}
      </div>
    )
  }
  return data.last_email_at ? (
    <Arrived>Already confirmed: email is coming in.</Arrived>
  ) : (
    <Watching>Watching for Gmail’s confirmation. This updates by itself.</Watching>
  )
}

/** Text to paste somewhere else, with its copy button. */
function PasteBox({ text, label }: { text: string; label: string }) {
  const { copied, copy } = useCopy()
  const done = copied === 'paste'
  return (
    <div className="mt-4 rounded-control border border-birch-300 bg-white p-3">
      <code className="block max-h-28 overflow-y-auto font-mono text-xs leading-relaxed break-words text-bark">
        {text}
      </code>
      <button type="button" className="btn-honey mt-3" onClick={() => void copy('paste', text)}>
        <Icon name={done ? 'check' : 'note'} size={15} />
        {done ? 'Copied' : label}
      </button>
      <span className="sr-only" aria-live="polite">
        {done ? 'Copied to the clipboard.' : ''}
      </span>
    </div>
  )
}

/** Words to paste one by one: press to copy, and a tick keeps your place in the list. */
function PasteWords({ words }: { words: string[] }) {
  const { copied, copy } = useCopy()
  const [used, setUsed] = useState<ReadonlySet<string>>(new Set())
  return (
    <div className="mt-4">
      <ul className="flex flex-wrap gap-2">
        {words.map((word) => (
          <li key={word} className="max-w-full">
            <button
              type="button"
              aria-label={used.has(word) ? `Copy ${word} again` : `Copy ${word}`}
              onClick={() => {
                void copy(word, word)
                setUsed((before) => new Set(before).add(word))
              }}
              className={`inline-flex min-h-10 max-w-full items-center gap-2 rounded-control border px-3 text-sm transition-colors ${
                used.has(word)
                  ? 'border-pine-200 bg-pine-50 text-pine-700'
                  : 'border-birch-300 bg-white text-bark hover:border-bark-400'
              }`}
            >
              <Icon name={used.has(word) ? 'check' : 'note'} size={14} className="shrink-0" />
              <span className="truncate">{word}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="hint tabular-nums">
        {words.filter((word) => used.has(word)).length} of {words.length} copied
      </p>
      <span className="sr-only" aria-live="polite">
        {copied ? `${copied} copied to the clipboard.` : ''}
      </span>
    </div>
  )
}

/** The steps, one open at a time. Mounted fresh when the provider or scope changes. */
function Stepper({ steps, data }: { steps: Step[]; data: Forwarding }) {
  // Coming back with Gmail's confirmation waiting: open the step that needs you.
  const [open, setOpen] = useState(() =>
    data.confirmation && !data.last_email_at
      ? Math.max(
          0,
          steps.findIndex((step) => step.live === 'confirm'),
        )
      : 0,
  )
  const baseId = useId()
  const go = (index: number) => {
    setOpen(index)
    // The button just pressed is gone with its step: carry the focus to the one that opened.
    document.getElementById(`${baseId}-${index}`)?.focus()
  }

  return (
    <ol>
      {steps.map((step, index) => {
        const isOpen = index === open
        const done = index < open || (step.live === 'arrival' && data.last_email_at !== null)
        const last = index === steps.length - 1
        return (
          <li key={step.title} className="relative flex gap-4 pb-3 last:pb-0">
            {!last && (
              <span
                aria-hidden
                className={`absolute top-9 bottom-0 left-4 w-px -translate-x-1/2 ${
                  index < open ? 'bg-pine-200' : 'bg-birch-300'
                }`}
              />
            )}
            <span
              aria-hidden
              className={`relative grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-semibold tabular-nums transition-colors duration-200 ${
                done
                  ? 'bg-pine text-birch-50'
                  : isOpen
                    ? 'bg-bark text-birch-50'
                    : 'bg-birch-200 text-bark-500'
              }`}
            >
              {done ? <Icon name="check" size={15} /> : index + 1}
            </span>
            <div className="min-w-0 flex-1">
              <h4 className="font-sans">
                <button
                  type="button"
                  id={`${baseId}-${index}`}
                  aria-expanded={isOpen}
                  aria-controls={`${baseId}-${index}-body`}
                  onClick={() => setOpen(index)}
                  className={`min-h-8 w-full rounded-control text-left text-base transition-colors ${
                    isOpen ? 'font-semibold text-bark' : 'font-medium text-bark-500 hover:text-bark'
                  }`}
                >
                  {step.title}
                </button>
              </h4>
              {isOpen && (
                <div id={`${baseId}-${index}-body`} className="view-in pt-1 pb-6">
                  <div
                    className={
                      step.sketch
                        ? 'grid gap-5 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] @2xl:gap-8'
                        : 'max-w-[65ch]'
                    }
                  >
                    <div className="min-w-0">
                      {step.body && (
                        <p className="text-sm leading-relaxed text-bark-700">{step.body}</p>
                      )}
                      {step.actions && (
                        <ol className="list-[lower-alpha] space-y-2.5 pl-5 text-sm leading-relaxed text-bark-700 marker:font-semibold marker:text-bark-500">
                          {step.actions.map((action, position) => (
                            <li key={position} className="pl-1">
                              {action}
                            </li>
                          ))}
                        </ol>
                      )}
                      {step.paste && <PasteBox {...step.paste} />}
                      {step.words && <PasteWords words={step.words} />}
                      {step.live && (
                        <div className="mt-4">
                          <LiveStatus kind={step.live} data={data} />
                        </div>
                      )}
                      {step.stuck && (
                        <p className="mt-4 text-sm leading-relaxed text-bark-700">
                          <span className="font-semibold text-bark">
                            {step.stuckTitle ?? 'If it looks different'}:
                          </span>{' '}
                          {step.stuck}
                        </p>
                      )}
                    </div>
                    {step.sketch && (
                      <div className="min-w-0">
                        <ScreenSketch {...step.sketch} />
                      </div>
                    )}
                  </div>
                  <div className="mt-5 flex gap-2">
                    {!last && (
                      <button type="button" className="btn-primary" onClick={() => go(index + 1)}>
                        Done, next step
                      </button>
                    )}
                    {index > 0 && (
                      <button type="button" className="btn-ghost" onClick={() => go(index - 1)}>
                        Back
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

/** The address on its own row with a copy button. */
export function AddressRow({ address }: { address: string }) {
  const { copied, copy } = useCopy()
  const done = copied === 'address'
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        readOnly
        value={address}
        aria-label="Your forwarding address"
        onFocus={(event) => event.currentTarget.select()}
        className="field w-full min-w-0 font-mono sm:w-auto sm:flex-1"
      />
      <button type="button" className="btn-honey" onClick={() => void copy('address', address)}>
        <Icon name={done ? 'check' : 'note'} size={15} />
        {done ? 'Copied' : 'Copy address'}
      </button>
      <p className="sr-only" aria-live="polite">
        {done ? 'Address copied to the clipboard.' : ''}
      </p>
    </div>
  )
}

/**
 * Setting up forwarding: which email you use, what to send, then the steps one at a time
 * with a sketch of each screen. Shared by Settings → Email and the onboarding email step.
 */
export function ForwardingGuide({ data, address }: { data: Forwarding; address: string }) {
  const [provider, setProvider] = useState<Provider>('gmail')
  const [scope, setScope] = useState<Scope>('keywords')
  const [keywords, setKeywords] = useState(DEFAULT_KEYWORDS)
  const providerName = useId()
  const scopeName = useId()
  const steps = stepsFor(provider, scope, address, keywords)
  const changed = keywords.join() !== DEFAULT_KEYWORDS.join()

  return (
    <div className="@container space-y-8">
      <fieldset>
        <legend className="font-semibold text-bark">Where does your job email arrive?</legend>
        <div className="mt-3 grid gap-3 @lg:grid-cols-3">
          {PROVIDERS.map(({ id, label, detail, mark }) => (
            <label key={id} className="choice items-center py-3">
              <input
                type="radio"
                name={providerName}
                className="sr-only"
                checked={provider === id}
                onChange={() => setProvider(id)}
              />
              <span className="shrink-0">{mark}</span>
              <span className="min-w-0">
                <span className="block font-medium">{label}</span>
                <span className="block text-xs text-bark-500">{detail}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="font-semibold text-bark">What should reach JobBear?</legend>
        <div className="mt-3 grid gap-3 @lg:grid-cols-2">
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
              <span className="mt-0.5 block text-sm text-bark-500">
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
              <span className="mt-0.5 block text-sm text-bark-500">
                Nothing gets missed. Best for an address you only use for job hunting.
              </span>
            </span>
          </label>
        </div>
        <div className="mt-5">
          {scope === 'keywords' ? (
            <ChipInput
              label="Words to look for in the subject or body"
              values={keywords}
              onChange={setKeywords}
              parse={parseKeywords}
              placeholder="Add a word or a company’s name"
              hint={
                <>
                  {keywords.length === 0
                    ? 'Add at least one word, or go back to the suggested ones. '
                    : 'The steps below use these words. '}
                  {changed && (
                    <button
                      type="button"
                      className="font-semibold text-bark underline underline-offset-2"
                      onClick={() => setKeywords(DEFAULT_KEYWORDS)}
                    >
                      Use the suggested words
                    </button>
                  )}
                </>
              }
            />
          ) : (
            <p className="max-w-[65ch] text-sm leading-relaxed text-bark-700">
              JobBear stores a copy of every email you forward, and its AI reads the subject and
              text to find the ones about jobs. Use your job-hunting address, not one with private
              mail.
            </p>
          )}
        </div>
      </fieldset>

      <section aria-label="Setup steps" className="border-t border-birch-200 pt-7">
        <Stepper key={`${provider}-${scope}`} steps={steps} data={data} />
      </section>
    </div>
  )
}
