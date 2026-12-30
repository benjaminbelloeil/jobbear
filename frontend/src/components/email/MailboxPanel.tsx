import { useState } from 'react'

import { useBilling } from '../../hooks/useBilling'
import { useDisconnectMailbox, useMailbox } from '../../hooks/useMailbox'
import { errorMessage } from '../../lib/apiErrors'
import { MAILBOX_NAMES, senderName, usesPassword } from '../../lib/mailboxChoice'
import { emailIsOff } from '../../lib/passes'
import SendingOff from '../billing/SendingOff'
import Icon from '../Icon'
import Panel from '../Panel'
import ErrorPanel from '../states/ErrorPanel'
import ConnectMailbox from './ConnectMailbox'
import { MailboxMark } from './MailboxPicker'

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
  const others = mailbox.providers.filter((provider) => provider !== mailbox.provider)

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
        <div className="flex flex-wrap items-center gap-3.5 rounded-control border border-pine-200 bg-pine-50 p-3">
          {mailbox.provider && (
            <span className="connect-logo">
              <MailboxMark id={mailbox.provider} size={22} />
            </span>
          )}
          <div className="min-w-0 flex-1 basis-40">
            <p className="font-semibold wrap-anywhere">{senderName(mailbox)}</p>
            <p className="flex items-center gap-1.5 text-sm text-pine-700">
              <Icon name="check" size={14} className="shrink-0" />
              {locked ? 'Still connected' : 'Connected'}
            </p>
          </div>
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
      {usesPassword(mailbox.provider) ? (
        <p className="mt-3 text-sm text-bark-500">
          JobBear uses your app password only to send. After you disconnect, delete it at{' '}
          {MAILBOX_NAMES[mailbox.provider]} too.
        </p>
      ) : (
        // Connecting another one says it below.
        mailbox.email &&
        (locked || others.length === 0) && (
          <p className="mt-3 text-sm text-bark-500">JobBear can send from it, but can’t read it.</p>
        )
      )}
      {mailbox.email && !locked && others.length > 0 && (
        <div className="mt-5 border-t border-birch-200 pt-5">
          <p className="mb-3 text-sm font-medium">Or send from another one</p>
          <ConnectMailbox providers={others} />
        </div>
      )}
      <p role="alert" className="mt-3 text-sm font-medium text-berry empty:hidden">
        {disconnect.error ? errorMessage(disconnect.error, 'That didn’t work. Try again.') : ''}
      </p>
    </Panel>
  )
}
