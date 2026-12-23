import { useStartTrial } from '../../hooks/useBilling'
import { errorMessage } from '../../lib/apiErrors'
import { TRIAL_DAYS } from '../../lib/passes'

/** Starts the free days of email. They begin at this click, never by themselves. */
export default function StartTrial({ onDark = false }: { onDark?: boolean }) {
  const start = useStartTrial()
  return (
    <>
      <button
        type="button"
        className="btn-honey"
        aria-disabled={start.isPending}
        onClick={() => {
          if (!start.isPending) start.mutate()
        }}
      >
        {start.isPending ? 'Starting…' : `Start my ${TRIAL_DAYS} free days`}
      </button>
      {start.isError && (
        <p
          role="alert"
          className={`w-full text-sm font-medium ${onDark ? 'text-birch-50' : 'text-berry'}`}
        >
          {errorMessage(start.error, 'That didn’t start. Try again in a moment.')}
        </p>
      )}
    </>
  )
}
