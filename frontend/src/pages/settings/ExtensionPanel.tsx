import { Link, useLocation } from 'react-router-dom'

import Panel from '../../components/Panel'
import { useDisconnectExtension, useExtensionConnections } from '../../hooks/useExtension'

const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

/** The browsers whose extension may save jobs. Nothing to show until one is connected. */
export default function ExtensionPanel() {
  const { pathname } = useLocation()
  const { data: connections = [] } = useExtensionConnections()
  const disconnect = useDisconnectExtension()
  if (connections.length === 0) return null

  return (
    <Panel
      title="Connected browsers"
      icon="extension"
      actions={
        pathname !== '/extension' && (
          <Link to="/extension" className="btn-ghost">
            About the extension
          </Link>
        )
      }
      description="These browsers can add jobs to your account. They can’t read your emails, notes or resumes."
    >
      <ul className="divide-y divide-birch-200">
        {connections.map(({ id, created_at }) => {
          const connected = `Connected ${day.format(new Date(created_at))}`
          return (
            <li key={id} className="flex items-center justify-between gap-4 py-2.5">
              <span className="text-sm">{connected}</span>
              <button
                type="button"
                aria-label={`Disconnect the browser: ${connected}`}
                disabled={disconnect.isPending}
                onClick={() => disconnect.mutate(id)}
                className="btn-ghost"
              >
                Disconnect
              </button>
            </li>
          )
        })}
      </ul>
      {disconnect.isError && (
        <p role="alert" className="mt-3 text-sm font-medium text-berry">
          It wasn’t disconnected. Try again in a moment.
        </p>
      )}
    </Panel>
  )
}
