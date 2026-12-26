import { isWebLink, linkHost } from '../../lib/webLink'
import type { Email } from '../../types'
import Icon from '../Icon'

/**
 * The email says the application still needs something from the user. Comes before the form that adds
 * it: finishing is the next step, and the site is named because the link is the sender's.
 */
export default function UnfinishedNotice({ email }: { email: Email }) {
  const url = email.finish_url && isWebLink(email.finish_url) ? email.finish_url : null
  return (
    <section
      aria-label="Application not finished"
      className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-control bg-honey-50 p-4 ring-1 ring-honey/40 ring-inset"
    >
      <div className="min-w-0 flex-1 basis-56">
        <p className="flex items-center gap-2 font-semibold">
          <Icon name="hourglass" size={17} className="shrink-0 text-honey-800" />
          You still have to finish this
        </p>
        <p className="mt-1 max-w-[60ch] text-sm leading-relaxed text-bark-700">
          {url
            ? 'This email says your application isn’t finished. Finish it on their site, or add it below and JobBear reminds you until it’s done.'
            : 'This email says your application isn’t finished. Open the whole email to find the link, or add it below and JobBear reminds you until it’s done.'}
        </p>
      </div>
      {url && (
        <div className="min-w-0">
          <a href={url} target="_blank" rel="noopener noreferrer" className="btn-honey">
            Finish application
            <Icon name="external" size={15} />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
          <p className="mt-1.5 text-sm break-all text-bark-700">Goes to {linkHost(url)}</p>
        </div>
      )}
    </section>
  )
}
