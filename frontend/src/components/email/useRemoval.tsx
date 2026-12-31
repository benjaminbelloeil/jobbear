import { useId, useRef, useState } from 'react'

import { useForgetSentEmail } from '../../hooks/useMailbox'
import { errorMessage } from '../../lib/apiErrors'
import type { SentEmail } from '../../types'
import { Bin } from '../DangerButton'

/** The bin on a sent email, and the question it asks. The question goes where the row wants it. */
export function useRemoval(email: SentEmail, onRemoved?: (email: SentEmail) => void) {
  const question = useId()
  const forget = useForgetSentEmail()
  const [asking, setAsking] = useState(false)
  const bin = useRef<HTMLButtonElement>(null)
  const keep = () => {
    setAsking(false)
    forget.reset()
    requestAnimationFrame(() => bin.current?.focus())
  }
  const button = (className = '') => (
    <button
      ref={bin}
      type="button"
      aria-expanded={asking}
      aria-label={`Remove the email to ${email.company}`}
      title="Remove"
      onClick={() => (asking ? keep() : setAsking(true))}
      className={`btn-ghost px-2.5 ${className}`}
    >
      <Bin />
    </button>
  )
  const confirm = asking && (
    <div
      role="group"
      aria-labelledby={question}
      className="mt-3 flex view-in flex-wrap items-center justify-between gap-3 rounded-control bg-ember-50 p-4"
    >
      <div className="min-w-0 grow basis-72 text-sm">
        <p id={question} className="font-semibold wrap-anywhere">
          Remove the email to {email.company} from JobBear?
        </p>
        <p className="mt-0.5 max-w-[65ch] text-bark-700">
          The one in your mailbox stays. Your follow-up reminder counts as if this wasn’t sent. This
          can’t be undone.
        </p>
        <p role="alert" className="mt-1 font-medium text-berry empty:hidden">
          {forget.error ? errorMessage(forget.error, 'It wasn’t removed. Try again.') : ''}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" autoFocus onClick={keep} className="btn-soft">
          Keep it
        </button>
        <button
          type="button"
          aria-disabled={forget.isPending || undefined}
          onClick={() => {
            if (forget.isPending) return
            // Not mutate's own onSuccess: the row is gone by then. The error shows above.
            forget.mutateAsync(email.id).then(
              () => onRemoved?.(email),
              () => undefined,
            )
          }}
          className="btn-danger py-2.5"
        >
          {forget.isPending ? 'Removing…' : 'Yes, remove it'}
        </button>
      </div>
    </div>
  )
  return { button, confirm }
}
