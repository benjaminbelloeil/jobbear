import type { ApplicationEmail } from '../../types'
import Icon from '../Icon'
import { EmailText } from '../inbox/WholeEmail'
import Panel from '../Panel'
import { CLASSIFICATION_LABELS } from '../statusStyles'

const received = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})

interface EmailsPanelProps {
  /** Newest first. */
  emails: ApplicationEmail[]
  failed: boolean
  /** The email being read, by id. The page can open one from the history or the next step. */
  open: number | null
  onOpen: (id: number | null) => void
}

/** The emails about one application. Nothing is shown when there are none. */
export default function EmailsPanel({ emails, failed, open, onOpen }: EmailsPanelProps) {
  if (emails.length === 0 && !failed) return null
  return (
    <Panel
      title="Emails"
      description="JobBear keeps the text, not the attachments. For a PDF, search your own mailbox for the subject."
    >
      {failed ? (
        <p className="text-sm text-bark-700">Couldn’t load the emails. Reload to try again.</p>
      ) : (
        <ul className="-mx-2 -my-1 divide-y divide-birch-200">
          {emails.map((email) => {
            const isOpen = email.id === open
            return (
              <li key={email.id} className="py-1">
                <button
                  id={`email-${email.id}`}
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => onOpen(isOpen ? null : email.id)}
                  className="flex w-full items-center gap-3 rounded-control px-2 py-2.5 text-left transition-colors duration-150 hover:bg-white"
                >
                  <span className="icon-tile">
                    <Icon name="mail" size={17} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium wrap-anywhere">
                      {email.subject || 'No subject'}
                    </span>
                    <span className="block text-sm wrap-anywhere text-bark-500">
                      {email.sender}
                    </span>
                    <span className="block text-sm text-bark-500">
                      <time dateTime={email.received_at}>
                        {received.format(new Date(email.received_at))}
                      </time>
                      {email.classification &&
                        email.classification !== 'OTHER' &&
                        `, ${CLASSIFICATION_LABELS[email.classification].toLowerCase()}`}
                    </span>
                  </span>
                  <Icon
                    name="chevronDown"
                    size={16}
                    className={`shrink-0 text-bark-500 transition-transform duration-200 ease-arrive ${isOpen ? 'rotate-180' : ''}`}
                  />
                </button>
                {isOpen && (
                  <div className="max-w-prose px-2 pt-1 pb-3 text-sm text-bark-700">
                    <EmailText email={email} />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
  )
}
