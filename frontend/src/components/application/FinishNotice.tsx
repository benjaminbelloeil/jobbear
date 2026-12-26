import { useApplicationLinks } from '../../hooks/useApplications'
import { useUpdateApplication } from '../../hooks/useMutations'
import { errorMessage } from '../../lib/apiErrors'
import { isWebLink, linkHost } from '../../lib/webLink'
import Icon from '../Icon'

/** On an application that still has to be finished: where to do that, and "it's done". */
export default function FinishNotice({ appId, onDone }: { appId: number; onDone: () => void }) {
  const links = useApplicationLinks(appId)
  const update = useUpdateApplication(appId)
  const url = links.data?.find(({ kind, url }) => kind === 'APPLICATION' && isWebLink(url))?.url

  return (
    <section
      aria-label="Application not finished"
      className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-4 rounded-panel bg-honey-50 p-5 ring-1 ring-honey/40 ring-inset"
    >
      <div className="min-w-0 flex-1 basis-64">
        <p className="flex items-center gap-2 font-semibold">
          <Icon name="pencil" size={17} className="shrink-0 text-honey-800" />
          This application isn’t finished
        </p>
        <p className="mt-1 max-w-[60ch] text-sm leading-relaxed text-bark-700">
          The company still needs something from you, like a form or your profile. It stays on your
          calendar until you say it’s done.
        </p>
        {url && (
          <p className="mt-1 text-sm break-all text-bark-700">The link goes to {linkHost(url)}</p>
        )}
        <p role="alert" className="mt-2 text-sm font-medium text-berry empty:hidden">
          {update.error ? errorMessage(update.error, 'That didn’t save. Try again.') : ''}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {url && (
          <a href={url} target="_blank" rel="noopener noreferrer" className="btn-honey">
            Finish application
            <Icon name="external" size={15} />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        )}
        <button
          type="button"
          aria-disabled={update.isPending || undefined}
          onClick={() => {
            if (!update.isPending) update.mutate({ next_action: 'WAITING' }, { onSuccess: onDone })
          }}
          className="btn-soft aria-disabled:cursor-wait aria-disabled:opacity-70"
        >
          <Icon name="check" size={15} />
          {update.isPending ? 'Saving…' : 'I finished it'}
        </button>
      </div>
    </section>
  )
}
