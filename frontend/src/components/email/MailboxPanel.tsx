import { useState } from 'react'

import { useBilling } from '../../hooks/useBilling'
import { useDisconnectMailbox, useMailbox } from '../../hooks/useMailbox'
import { errorMessage } from '../../lib/apiErrors'
import { MAILBOX_NAMES, senderName, usesPassword } from '../../lib/mailboxChoice'
import { emailIsOff } from '../../lib/passes'
import SendingOff from '../billing/SendingOff'
import Panel from '../Panel'
import ErrorPanel from '../states/ErrorPanel'
import ConnectMailbox from './ConnectMailbox'

/** Settings → Email: the mailbox you send from. Not shown if this server can't send. */
export default function MailboxPanel() {
  const query = useMailbox()
  const mailbox = query.data
  const billing = useBilling().data
  const locked = emailIsOff(billing) ? billing : undefined
  const disconnect = useDisconnectMailbox()
  const [asking, setAsking] = useState(false)
  if (query.isError && !mailbox) {
    return (
      <ErrorPanel
        compact
        error={query.error}
        what="your mailbox connection"
        onRetry={() => void query.refetch()}
      />
    )
  }
  if (!mailbox?.providers.length) return null

  return (
    <Panel
      title="Send from your mailbox"
      icon="send"
      description="Write to companies from JobBear. Replies go to your own inbox."
    >
      {locked && (
        <div className={mailbox.email ? 'mb-5' : ''}>
          <SendingOff billing={locked} />
        </div>
      )}
      {!mailbox.email ? (
        !locked && <ConnectMailbox providers={mailbox.providers} />
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <p className="min-w-0 flex-1 basis-60 text-sm text-bark-700">
            {locked ? 'Still connected:' : 'You send from'}{' '}
            <strong className="wrap-anywhere text-bark">{senderName(mailbox)}</strong>.{' '}
            {usesPassword(mailbox.provider)
              ? `JobBear uses your app password only to send. After you disconnect, delete it at ${MAILBOX_NAMES[mailbox.provider]} too.`
              : 'JobBear can’t read this mailbox.'}
          </p>
          {asking ? (
            <div role="group" aria-label="Disconnect your mailbox" className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-disabled={disconnect.isPending || undefined}
                onClick={() => {
                  if (!disconnect.isPending)
                    disconnect.mutate(undefined, { onSuccess: () => setAsking(false) })
                }}
                className="btn-primary"
              >
                {disconnect.isPending ? 'Disconnecting…' : 'Yes, disconnect'}
              </button>
              <button type="button" onClick={() => setAsking(false)} className="btn-soft">
                Keep it
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setAsking(true)} className="btn-soft">
              Disconnect
            </button>
          )}
        </div>
      )}
      <p role="alert" className="mt-3 text-sm font-medium text-berry empty:hidden">
        {disconnect.error ? errorMessage(disconnect.error, 'That didn’t work. Try again.') : ''}
      </p>
    </Panel>
  )
}
