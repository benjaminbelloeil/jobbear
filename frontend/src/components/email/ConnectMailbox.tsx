import { useId, useState } from 'react'

import { useConnectMailbox, useConnectPassword, useMailbox } from '../../hooks/useMailbox'
import { errorMessage, hasStatus } from '../../lib/apiErrors'
import {
  APP_PASSWORD_HELP,
  MAILBOX_NAMES,
  type PasswordProvider,
  usesPassword,
} from '../../lib/mailboxChoice'
import { ApiError } from '../../api/client'
import type { MailProvider } from '../../types'
import Icon from '../Icon'
import { MailboxMark } from './MailboxPicker'

const ACCOUNTS: Record<MailProvider, string> = {
  gmail: 'Personal or Google Workspace',
  outlook: 'Hotmail, Live, Microsoft 365',
  icloud: 'me.com or mac.com too',
  yahoo: 'Personal Yahoo Mail',
}

/** One row for each mailbox you can connect here, with what JobBear can and can't do. */
export default function ConnectMailbox({ providers }: { providers: MailProvider[] }) {
  const id = useId()
  const connect = useConnectMailbox()
  // Here, not in the form: a login still going has to hold back the other buttons too, or the one
  // that finishes last would win.
  const login = useConnectPassword()
  const busy = connect.isPending || login.isPending
  const connected = useMailbox().data
  const [typing, setTyping] = useState<PasswordProvider>()
  const bySignIn = providers.some((provider) => !usesPassword(provider))
  return (
    <div>
      <div className="grid gap-2.5">
        {providers.map((provider) => (
          <button
            key={provider}
            type="button"
            aria-label={`Connect ${MAILBOX_NAMES[provider]}`}
            aria-describedby={`${id}-${provider}`}
            aria-disabled={busy || undefined}
            aria-expanded={usesPassword(provider) ? typing === provider : undefined}
            onClick={() => {
              if (busy) return
              login.reset()
              if (usesPassword(provider)) setTyping(typing === provider ? undefined : provider)
              else {
                setTyping(undefined)
                connect.mutate(provider)
              }
            }}
            className="group connect-row aria-disabled:cursor-wait aria-disabled:opacity-70"
          >
            <span className="connect-logo">
              <MailboxMark id={provider} size={22} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{MAILBOX_NAMES[provider]}</span>
              <span id={`${id}-${provider}`} className="block text-sm text-bark-500">
                {ACCOUNTS[provider]}
              </span>
            </span>
            <span className="connect-go">
              {connect.isPending && connect.variables === provider
                ? `Opening ${provider === 'gmail' ? 'Google' : 'Microsoft'}…`
                : 'Connect'}
              <Icon
                name="arrowRight"
                size={14}
                className="transition-transform duration-200 ease-arrive group-hover:translate-x-0.5"
              />
            </span>
          </button>
        ))}
      </div>
      {typing && <PasswordForm key={typing} provider={typing} connect={login} />}
      {!typing && bySignIn && (
        <p className="mt-3 flex max-w-[60ch] items-start gap-2 text-sm text-bark-500">
          <Icon name="shield" size={16} className="mt-0.5 shrink-0 text-pine" />
          <span>
            JobBear can send for you and nothing more: it can’t read, change or delete your email.
            Nothing is sent until you confirm it.
          </span>
        </p>
      )}
      {connected?.provider && connected.email && !providers.includes(connected.provider) && (
        <p className="mt-2 max-w-[60ch] text-sm wrap-anywhere text-bark-700">
          This replaces {connected.email}. JobBear sends from one mailbox at a time.
        </p>
      )}
      <p role="alert" className="mt-2 text-sm font-medium text-berry empty:hidden">
        {connect.error
          ? connect.error.message === 'storage'
            ? 'Your browser blocks site storage, which this needs. Allow it, then try again.'
            : errorMessage(connect.error, 'That didn’t work. Try again.')
          : ''}
      </p>
    </div>
  )
}

/** iCloud and Yahoo have no permission that only sends, so they take an app password. */
function PasswordForm({
  provider,
  connect,
}: {
  provider: PasswordProvider
  connect: ReturnType<typeof useConnectPassword>
}) {
  const id = useId()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const name = MAILBOX_NAMES[provider]
  const help = APP_PASSWORD_HELP[provider]
  // What was wrong with the old one says nothing about the new one.
  const edited = () => {
    if (connect.isError) connect.reset()
  }
  const refused = connect.error instanceof ApiError ? connect.error.detail : undefined
  return (
    <form
      className="mt-4 max-w-md"
      onSubmit={(event) => {
        event.preventDefault()
        if (!connect.isPending) connect.mutate({ provider, email: email.trim(), password })
      }}
    >
      <label htmlFor={`${id}-email`} className="block label">
        {name} address
      </label>
      <input
        id={`${id}-email`}
        type="email"
        required
        autoFocus
        autoComplete="email"
        maxLength={320}
        value={email}
        onChange={(event) => {
          setEmail(event.target.value)
          edited()
        }}
        placeholder={help.example}
        className="mt-1.5 field"
      />
      <label htmlFor={`${id}-password`} className="mt-4 block label">
        App password
      </label>
      <input
        id={`${id}-password`}
        type="password"
        required
        autoComplete="off"
        maxLength={200}
        value={password}
        onChange={(event) => {
          setPassword(event.target.value)
          edited()
        }}
        aria-describedby={`${id}-help`}
        className="mt-1.5 field"
      />
      <p id={`${id}-help`} className="mt-1.5 text-sm text-bark-500">
        Not your usual password. {help.how}{' '}
        <a
          href={help.url}
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2 hover:text-bark"
        >
          How to make one
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      </p>
      <p className="mt-3 text-sm text-bark-700">
        {name} has no permission just for sending, so this password could also open your mailbox.
        JobBear uses it only to send what you confirm, and keeps it encrypted. You can delete it at{' '}
        {name} at any time.
      </p>
      <button
        type="submit"
        aria-disabled={connect.isPending || undefined}
        className="btn-primary mt-4 aria-disabled:cursor-wait aria-disabled:opacity-70"
      >
        {connect.isPending ? 'Checking…' : `Connect ${name}`}
      </button>
      <p role="alert" className="mt-2 text-sm font-medium text-berry empty:hidden">
        {!connect.error
          ? ''
          : refused === 'wrong_password'
            ? `${name} didn’t accept that. Check the address, and that it’s an app password.`
            : refused === 'provider'
              ? `${name} didn’t answer. Nothing was changed. Try again in a minute.`
              : hasStatus(connect.error, 422)
                ? 'Check the address and the password, then try again.'
                : errorMessage(connect.error, 'That didn’t work. Try again.')}
      </p>
    </form>
  )
}
