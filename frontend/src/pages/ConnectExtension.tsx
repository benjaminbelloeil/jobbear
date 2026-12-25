import { useState } from 'react'
import { Link } from 'react-router-dom'

import SignInShell from '../components/SignInShell'
import { useAccount } from '../hooks/useAccount'
import { useConnectExtension } from '../hooks/useExtension'
import { usePageTitle } from '../hooks/usePageTitle'
import { errorMessage } from '../lib/apiErrors'
import { clearExtensionKey, codeOf, extensionKey } from '../lib/extensionLink'
import { isDemo } from '../mode'

/**
 * /connect-extension#key=…: opened by the browser extension. Any site could open it with a key
 * of its own, so nothing happens until the user has compared the code and pressed Connect.
 */
export default function ConnectExtension() {
  usePageTitle('Connect the extension')
  const [key] = useState(extensionKey)
  const account = useAccount()
  const connect = useConnectExtension()

  if (connect.isSuccess) {
    return (
      <Message title="Connected">
        Go back to the job’s tab. The JobBear panel is ready to save it.
      </Message>
    )
  }
  if (isDemo() || !key) {
    return (
      <Message title={isDemo() ? 'The demo has no account' : 'Start from the extension'}>
        {isDemo()
          ? 'Connect the extension to a real JobBear account instead.'
          : 'Click the bear in your browser’s toolbar, then press Connect to JobBear.'}
      </Message>
    )
  }
  return (
    <SignInShell>
      <h1 className="mt-6 font-display text-2xl font-bold tracking-tight text-balance">
        Connect the browser extension?
      </h1>
      <p className="mt-2 text-bark-700">
        It will be able to add jobs to {account.data?.email ?? 'your account'} and see which ones
        you already saved. It can’t read your emails, notes or resumes.
      </p>
      <p className="mt-5 text-bark-700">
        Check that the JobBear panel shows this code:
        <strong className="mt-1 block font-display text-3xl tracking-wide text-bark tabular-nums">
          {codeOf(key)}
        </strong>
      </p>
      <p className="mt-3 text-sm text-bark-500">
        If you didn’t start this from the extension, close this page.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link to="/dashboard" replace onClick={clearExtensionKey} className="btn-ghost">
          Cancel
        </Link>
        <button
          type="button"
          disabled={connect.isPending}
          onClick={() => connect.mutate(key, { onSuccess: clearExtensionKey })}
          className="btn-honey"
        >
          {connect.isPending ? 'Connecting…' : 'Connect'}
        </button>
      </div>
      {connect.isError && (
        <p role="alert" className="mt-4 text-sm font-medium text-berry">
          {errorMessage(connect.error, 'The extension wasn’t connected. Try again.')}
        </p>
      )}
    </SignInShell>
  )
}

function Message({ title, children }: { title: string; children: string }) {
  return (
    <SignInShell>
      <div role="status" className="mt-6">
        <h1 className="font-display text-2xl font-bold tracking-tight text-balance">{title}</h1>
        <p className="mt-2 text-bark-700">{children}</p>
        <Link to="/dashboard" replace className="btn-ghost mt-6">
          Open JobBear
        </Link>
      </div>
    </SignInShell>
  )
}
