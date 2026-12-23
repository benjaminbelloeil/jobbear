import type { FormEventHandler } from 'react'
import { Link } from 'react-router-dom'

import Icon from '../Icon'

export type WaitlistStatus = 'idle' | 'sending' | 'done' | 'error'

export interface WaitlistPass {
  /** Sent as the `pass` field: "hunt" or "season". */
  value: 'hunt' | 'season'
  name: string
  founding: string
  days: number
}

interface WaitlistFormProps {
  passes: WaitlistPass[]
  /** Which state to show, from the request. */
  status?: WaitlistStatus
  /** Reads `email`, `pass` and `website` from the form's FormData and sends them. */
  onSubmit?: FormEventHandler<HTMLFormElement>
  labelledBy?: string
}

/**
 * The "tell me when it opens" form. Presentation only: the parent passes `status` and
 * `onSubmit` (Landing uses hooks/useWaitlist). Fields carry `name`s: `email`, `pass`, and the
 * `website` honeypot.
 */
export default function WaitlistForm({
  passes,
  status = 'idle',
  onSubmit = (event) => event.preventDefault(),
  labelledBy,
}: WaitlistFormProps) {
  const sending = status === 'sending'
  // One live region that stays mounted, so screen readers hear each change of state.
  const announcement =
    status === 'sending'
      ? 'Saving your email…'
      : status === 'done'
        ? 'You’re on the list. We’ll email you when Cloud opens.'
        : status === 'error'
          ? 'That didn’t go through. Check your connection and try again.'
          : ''

  return (
    <div>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
      {status === 'done' ? (
        <div className="flex view-in items-start gap-4 rounded-panel bg-pine-50 p-5">
          <span className="badge-pop grid h-10 w-10 shrink-0 place-items-center rounded-full bg-pine text-birch-50">
            <Icon name="check" size={20} />
          </span>
          <div>
            <p className="font-display text-lg font-bold text-pine-700">You’re on the list</p>
            <p className="mt-1 text-sm text-bark-700">
              We’ll email you once, the day Cloud opens. The founding price goes to the first 50
              buyers, so it’s worth coming early.
            </p>
          </div>
        </div>
      ) : (
        <form
          aria-labelledby={labelledBy}
          aria-busy={sending}
          // While sending, the form stays focusable (no disabled fieldset, which would drop
          // focus to the page); 6.10b's handler ignores a second submit instead.
          onSubmit={onSubmit}
          className="space-y-3"
        >
          <fieldset>
            <legend className="sr-only">Which pass do you want?</legend>
            <div className="grid grid-cols-2 gap-2">
              {passes.map((pass) => (
                <label
                  key={pass.value}
                  className="relative flex cursor-pointer items-center gap-3 rounded-control border border-birch-300 bg-birch px-3.5 py-3 transition-colors duration-150 hover:border-bark-400 has-checked:border-bark has-checked:bg-white has-focus-visible:ring-4 has-focus-visible:ring-honey/30"
                >
                  <input
                    type="radio"
                    name="pass"
                    value={pass.value}
                    defaultChecked={pass.value === 'season'}
                    className="radio mt-0"
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{pass.name}</span>
                    <span className="block text-xs text-bark-500 tabular-nums">
                      {pass.founding} for {pass.days} days
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          {/* Honeypot: off-screen, unreachable by Tab and hidden from screen readers, so only
            bots fill it in. The Worker answers them "ok" and saves nothing. */}
          <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
            <label>
              Website
              <input type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
            </label>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <label htmlFor="waitlist-email" className="sr-only">
              Email
            </label>
            <input
              id="waitlist-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              readOnly={sending}
              placeholder="you@example.com"
              aria-describedby="reserve-note"
              aria-invalid={status === 'error' || undefined}
              className="field py-3"
            />
            <button
              type="submit"
              aria-disabled={sending || undefined}
              className="btn-sheen btn-primary shrink-0 btn-lift btn-lg aria-disabled:cursor-progress aria-disabled:opacity-80"
            >
              {sending ? (
                <>
                  <Icon name="loader" size={18} className="animate-spin" />
                  Saving…
                </>
              ) : (
                'Tell me when it opens'
              )}
            </button>
          </div>

          {status === 'error' ? (
            <p id="reserve-note" className="flex view-in items-start gap-2 text-sm text-berry">
              <Icon name="alert" size={16} className="mt-0.5" />
              That didn’t go through, and nothing was saved. Check your connection and try again.
            </p>
          ) : (
            <p id="reserve-note" className="text-sm text-bark-500">
              We’ll email you once, when Cloud opens. Nothing is charged today.{' '}
              <Link to="/privacy" className="text-bark underline underline-offset-4">
                Privacy policy
              </Link>
            </p>
          )}
        </form>
      )}
    </div>
  )
}
