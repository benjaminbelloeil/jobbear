import { Link } from 'react-router-dom'

import { useCopy } from '../../hooks/useCopy'
import { useForwarding } from '../../hooks/useForwarding'
import Icon from '../Icon'

/**
 * After a sync that found nothing: why an email can be missing, and how to send it in.
 *
 * With forwarding, JobBear never sees the mailbox, only what is sent to its address, so
 * "Sync now" can't go and get an email the user's own provider put in spam.
 */
export default function MissingEmail() {
  const address = useForwarding().data?.address
  const { copied, copy } = useCopy()
  if (!address) return null
  const done = copied === 'address'
  return (
    <section aria-labelledby="missing-email" className="mb-6 panel p-5 sm:p-6">
      <h2 id="missing-email" className="text-base font-bold tracking-tight">
        Missing an email?
      </h2>
      <p className="mt-1 max-w-[65ch] text-sm leading-relaxed text-bark-700">
        JobBear only sees email forwarded to it. Your mailbox doesn’t forward spam, so look there
        first. Moving the email to your inbox doesn’t send it: open it, press Forward and send it to
        your JobBear address.
      </p>
      <p className="mt-3 font-mono text-sm break-all text-bark select-all">{address}</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className="btn-soft" onClick={() => void copy('address', address)}>
          <Icon name={done ? 'check' : 'note'} size={15} />
          {done ? 'Copied' : 'Copy address'}
        </button>
        <Link to="/settings?tab=email" className="btn-ghost">
          Keep job email out of spam
        </Link>
        <span className="sr-only" aria-live="polite">
          {done ? 'Address copied to the clipboard.' : ''}
        </span>
      </div>
    </section>
  )
}
