import type { Ref } from 'react'

import { useUpdateApplication } from '../../hooks/useMutations'
import { errorMessage } from '../../lib/apiErrors'
import type { Application } from '../../types'
import NextStep from '../NextStep'

/** The next step, and a way to say by hand that the application still has to be finished. */
export default function NextStepValue({
  app,
  ref,
  onChanged,
}: {
  app: Application
  ref: Ref<HTMLSpanElement>
  onChanged: () => void
}) {
  const update = useUpdateApplication(app.id)
  return (
    <>
      <span ref={ref} tabIndex={-1} className="rounded-md">
        <NextStep action={app.next_action} />
      </span>
      {app.status === 'APPLIED' && app.next_action !== 'FINISH_APPLICATION' && (
        <button
          type="button"
          aria-disabled={update.isPending || undefined}
          onClick={() => {
            if (!update.isPending)
              update.mutate({ next_action: 'FINISH_APPLICATION' }, { onSuccess: onChanged })
          }}
          className="ml-3 rounded-md text-sm text-bark-500 underline underline-offset-2 hover:text-bark aria-disabled:cursor-wait aria-disabled:opacity-60"
        >
          {update.isPending ? 'Saving…' : 'I still have to finish it'}
        </button>
      )}
      <span role="alert" className="mt-1 block text-sm font-medium text-berry empty:hidden">
        {update.error ? errorMessage(update.error, 'That didn’t save. Try again.') : ''}
      </span>
    </>
  )
}
