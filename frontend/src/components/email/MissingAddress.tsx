import { useNoContact } from '../../hooks/useMutations'
import { errorMessage } from '../../lib/apiErrors'
import { findEmailPrompt } from '../../lib/aiPrompts'
import type { Application } from '../../types'
import CopyPrompt from '../CopyPrompt'
import Icon from '../Icon'

/** What to do without an address: have your own AI look for it, or say that there is none. */
export default function MissingAddress({ app, onNone }: { app: Application; onNone?: () => void }) {
  const none = useNoContact(app)
  return (
    <div className="flex flex-wrap items-center gap-2">
      <CopyPrompt prompt={findEmailPrompt([app])} finds="their email" />
      <button
        type="button"
        aria-disabled={none.isPending || undefined}
        onClick={() => {
          if (none.isPending) return
          // Not mutate's own onSuccess: this is off the page by then. The error shows below.
          none.mutateAsync(true).then(onNone, () => undefined)
        }}
        className="btn-ghost aria-disabled:cursor-wait aria-disabled:opacity-70"
      >
        <Icon name="x" size={15} />
        {none.isPending ? 'Saving…' : 'They have no email'}
      </button>
      <p role="alert" className="order-last basis-full text-sm font-medium text-berry empty:hidden">
        {none.error ? errorMessage(none.error, 'That didn’t save. Try again.') : ''}
      </p>
    </div>
  )
}
