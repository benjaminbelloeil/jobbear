import { useConnectMailbox } from '../../hooks/useMailbox'
import { errorMessage } from '../../lib/apiErrors'
import Icon from '../Icon'

/** The button that connects Gmail, with what it can and can't do. */
export default function ConnectGmailButton() {
  const connect = useConnectMailbox()
  return (
    <div>
      <button
        type="button"
        aria-disabled={connect.isPending || undefined}
        onClick={() => {
          if (!connect.isPending) connect.mutate()
        }}
        className="btn-primary aria-disabled:cursor-wait aria-disabled:opacity-70"
      >
        <Icon name="mail" size={15} />
        {connect.isPending ? 'Opening Google…' : 'Connect Gmail'}
      </button>
      <p className="mt-2 max-w-[60ch] text-sm text-bark-500">
        Google lets JobBear send for you and nothing more: it can’t read, change or delete your
        email. Nothing is sent until you confirm it.
      </p>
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
