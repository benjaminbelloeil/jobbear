import { useState } from 'react'

import { useBilling } from '../../hooks/useBilling'
import { useDisconnectMailbox, useMailbox } from '../../hooks/useMailbox'
import { errorMessage } from '../../lib/apiErrors'
import { MAILBOX_NAMES, usesPassword } from '../../lib/mailboxChoice'
import { emailIsOff } from '../../lib/passes'
import SendingOff from '../billing/SendingOff'
import Icon from '../Icon'
import Panel from '../Panel'
import ErrorPanel from '../states/ErrorPanel'
import ConnectMailbox from './ConnectMailbox'
import { MailboxMark } from './MailboxPicker'

/** Settings → Email: the mailboxes you send from. Not shown if this server can't send. */
export default function MailboxPanel() {
  const query = useMailbox()
  const mailbox = query.data
  const billing = useBilling().data
  const locked = emailIsOff(billing) ? billing : undefined
  const disconnect = useDisconnectMailbox()
  /** The id of the one they are about to disconnect. */
  const [asking, setAsking] = useState<number | null>(null)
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
  const accounts = mailbox.mailboxes
  const passwords = [...new Set(accounts.map(({ provider }) => provider))].filter(usesPassword)

  return (
    <Panel
      title="Send from your mailbox"
      icon="send"
      description="Write to companies from JobBear. Replies go to your own inbox."
    >
      {locked && (
        <div className={accounts.length > 0 ? 'mb-5' : ''}>
          <SendingOff billing={locked} />
        </div>
      )}
      {accounts.length > 0 && (
        <ul className="grid gap-2.5">
          {accounts.map((account) => (
            <li
              key={account.id}
              className="flex flex-wrap items-center gap-3.5 rounded-control border border-pine-200 bg-pine-50 p-3"
            >
              <span className="connect-logo">
                <MailboxMark id={account.provider} size={22} />
              </span>
              <div className="min-w-0 flex-1 basis-40">
                <p className="font-semibold wrap-anywhere">{account.email}</p>
                <p className="flex items-center gap-1.5 text-sm text-pine-700">
                  <Icon name="check" size={14} className="shrink-0" />
                  {MAILBOX_NAMES[account.provider]}, {locked ? 'still connected' : 'connected'}
                </p>
              </div>
              {asking === account.id ? (
                <div
                  role="group"
                  aria-label={`Disconnect ${account.email}`}
                  className="flex view-in flex-wrap gap-2"
                >
                  <button
                    type="button"
                    aria-disabled={disconnect.isPending || undefined}
                    onClick={() => {
                      if (!disconnect.isPending)
                        disconnect.mutate(account.id, { onSuccess: () => setAsking(null) })
                    }}
                    className="btn-primary"
                  >
                    {disconnect.isPending ? 'Disconnecting…' : 'Yes, disconnect'}
                  </button>
                  <button type="button" onClick={() => setAsking(null)} className="btn-soft">
                    Keep it
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  aria-label={`Disconnect ${account.email}`}
                  onClick={() => {
                    if (!disconnect.isPending) setAsking(account.id)
                  }}
                  className="btn-soft"
                >
                  Disconnect
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {passwords.length > 0 && (
        <p className="mt-3 text-sm text-bark-500">
          JobBear uses your app password only to send. After you disconnect, delete it at{' '}
          {passwords.map((provider) => MAILBOX_NAMES[provider]).join(' and ')} too.
        </p>
      )}
      {!locked && (
        <div className={accounts.length > 0 ? 'mt-5 border-t border-birch-200 pt-5' : ''}>
          {accounts.length > 0 && <p className="mb-3 text-sm font-medium">Add another mailbox</p>}
          <ConnectMailbox providers={mailbox.providers} />
        </div>
      )}
      <p role="alert" className="mt-3 text-sm font-medium text-berry empty:hidden">
        {disconnect.error ? errorMessage(disconnect.error, 'That didn’t work. Try again.') : ''}
      </p>
    </Panel>
  )
}
