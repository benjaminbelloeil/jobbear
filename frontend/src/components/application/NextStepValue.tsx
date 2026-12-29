import type { Ref } from 'react'

import { useUpdateApplication } from '../../hooks/useMutations'
import { errorMessage } from '../../lib/apiErrors'
import type { Application, NextAction } from '../../types'
import NextStep from '../NextStep'

/** What you can say about the step by hand: that it is done, or that it is still yours. */
function answerFor({ status, next_action }: Application): [string, NextAction] | null {
  if (next_action === 'PREPARE_OA') return ['I did the test', 'WAITING']
  if (next_action === 'PREPARE_INTERVIEW') return ['I did the interview', 'WAITING']
  if (status === 'APPLIED' && next_action !== 'FINISH_APPLICATION')
    return ['I still have to finish it', 'FINISH_APPLICATION']
  if (next_action !== 'WAITING') return null
  if (status === 'OA') return ['I still have a test to do', 'PREPARE_OA']
  if (status === 'INTERVIEWING') return ['I still have an interview', 'PREPARE_INTERVIEW']
  return null
}

/** The next step, and a way to correct it by hand when no email told JobBear. */
export default function NextStepValue({
  app,
  ref,
  onChanged,
  onOpenEmail,
}: {
  app: Application
  ref: Ref<HTMLSpanElement>
  onChanged: () => void
  /** Opens the email that asked for this step. Left out when no email did. */
  onOpenEmail?: () => void
}) {
  const update = useUpdateApplication(app.id)
  const answer = answerFor(app)
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span ref={ref} tabIndex={-1} className="rounded-md">
        <NextStep action={app.next_action} />
      </span>
      {onOpenEmail && (
        <button
          type="button"
          onClick={onOpenEmail}
          className="rounded-md text-sm font-medium text-bark underline underline-offset-2"
        >
          Open the email
        </button>
      )}
      {answer && (
        <button
          type="button"
          aria-disabled={update.isPending || undefined}
          onClick={() => {
            if (!update.isPending)
              update.mutate({ next_action: answer[1] }, { onSuccess: onChanged })
          }}
          className="rounded-md text-sm text-bark-500 underline underline-offset-2 hover:text-bark aria-disabled:cursor-wait aria-disabled:opacity-60"
        >
          {update.isPending ? 'Saving…' : answer[0]}
        </button>
      )}
      <span role="alert" className="basis-full text-sm font-medium text-berry empty:hidden">
        {update.error ? errorMessage(update.error, 'That didn’t save. Try again.') : ''}
      </span>
    </span>
  )
}
