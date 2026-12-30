import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { OUTCOME_META } from '../../components/charts/emailOutcomes'
import Icon from '../../components/Icon'
import Panel from '../../components/Panel'
import ErrorPanel from '../../components/states/ErrorPanel'
import { CLASSIFICATION_LABELS } from '../../components/statusStyles'
import { useIsHosted } from '../../hooks/useBilling'
import { useEmailActivity } from '../../hooks/useEmailActivity'
import { plural } from '../../lib/time'
import type { EmailActivity, EmailRecord } from '../../types'
import { LEGAL } from '../legal/legal'
import ExtensionPanel from './ExtensionPanel'

const REPO_URL = 'https://github.com/benjaminbelloeil/jobbear'

const when = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})

/** "Nimbus Jobs <jobs@nimbus.example>" → "Nimbus Jobs"; a bare address stays as it is. */
const senderName = (sender: string) =>
  sender
    .replace(/<[^>]*>\s*$/, '')
    .replaceAll('"', '')
    .trim() || sender.replace(/[<>]/g, '')

/**
 * Settings → Privacy: what happens to a forwarded email, what is kept, and what the AI
 * read lately. Keep the words true to the code (services/email_intake.py for what is
 * stored, integrations/classifier.py for what the AI gets).
 */
export default function PrivacySettings() {
  const { hosted } = useIsHosted()
  const activity = useEmailActivity()
  const retry = () => void activity.refetch()

  return (
    <div className="space-y-6">
      <section
        aria-labelledby="privacy-title"
        className="rounded-panel bg-bark p-6 text-birch-50 sm:p-8"
      >
        <h2 id="privacy-title" className="text-xl font-bold tracking-tight">
          What happens to an email you forward
        </h2>
        <div className="mt-5 grid gap-6 md:grid-cols-3">
          <Fact title="JobBear stores it">
            Sender, subject, text and links, plus the event in a calendar invite. Other attachments
            are dropped, and job alerts and newsletters aren’t kept.
          </Fact>
          <Fact
            title={LEGAL.aiReadsWholeEmail ? 'The AI reads the text' : 'The AI reads the start'}
          >
            {LEGAL.aiReadsWholeEmail
              ? 'The subject and text, to tell a rejection from an interview. Never attachments, your notes or your other applications.'
              : 'The subject and first 500 characters, to tell a rejection from an interview. Never the rest, your notes or your other applications.'}
          </Fact>
          <Fact title="Only you can open it">
            {hosted
              ? 'Your address is random and private, and only your account can see what lands in it.'
              : 'It stays on the server you run, apart from what your AI provider reads.'}
          </Fact>
        </div>
      </section>

      <Panel
        title="What the AI read lately"
        icon="sparkle"
        description="The newest emails, what the AI thought each one was, and what happened next."
        actions={
          <Link to="/settings?tab=email" className="btn-soft">
            Block a sender
          </Link>
        }
      >
        {activity.isError ? (
          <ErrorPanel error={activity.error} what="the list" onRetry={retry} compact />
        ) : !activity.data ? (
          <div className="h-64" aria-busy="true" aria-label="Loading the list" />
        ) : activity.data.recent.length === 0 ? (
          <p className="text-sm text-bark-500">No email in the last 30 days.</p>
        ) : (
          <RecentReads records={activity.data.recent} />
        )}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="What JobBear keeps"
          icon="file"
          description="Until you delete it, or your account."
        >
          {activity.data ? (
            <Stored stored={activity.data.stored} />
          ) : (
            <p className="text-sm text-bark-500">
              {activity.isError ? 'Couldn’t count it just now.' : 'Counting…'}
            </p>
          )}
        </Panel>
        <Panel title="It’s your data" icon="shield" description="Take it with you, or erase it.">
          <p className="text-sm leading-relaxed text-bark-700">
            Download everything as one file, or delete your account and all of it. Deleting is
            immediate and can’t be undone.
          </p>
          <Link to="/settings?tab=account#data" className="btn-honey mt-4">
            <Icon name="download" size={15} />
            Export or delete
          </Link>
          <p className="mt-6 border-t border-birch-200 pt-4 text-sm leading-relaxed text-bark-500">
            JobBear is open source, so{' '}
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-bark underline underline-offset-2"
            >
              you can check all of this
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            .
            {hosted && (
              <>
                {' '}
                The{' '}
                <Link
                  to="/privacy"
                  className="font-semibold text-bark underline underline-offset-2"
                >
                  privacy policy
                </Link>{' '}
                has the full details.
              </>
            )}
          </p>
        </Panel>
      </div>
      <ExtensionPanel />
    </div>
  )
}

function Fact({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="font-sans text-sm font-semibold text-honey">{title}</h3>
      <p className="mt-1.5 text-sm leading-relaxed text-birch-300">{children}</p>
    </div>
  )
}

function Stored({ stored }: { stored: EmailActivity['stored'] }) {
  const rows = [
    { label: 'Applications', detail: 'With your notes', count: stored.applications },
    { label: 'Status changes', detail: 'The history of each one', count: stored.status_changes },
    { label: 'Emails', detail: 'Text, links and invite dates', count: stored.emails },
  ]
  return (
    <dl className="divide-y divide-birch-200 text-sm">
      {rows.map((row) => (
        <div
          key={row.label}
          className="flex items-baseline justify-between gap-4 py-3 first:pt-0 last:pb-0"
        >
          <dt>
            <span className="block font-semibold">{row.label}</span>
            <span className="block text-bark-500">{row.detail}</span>
          </dt>
          <dd className="font-semibold tabular-nums">{row.count.toLocaleString()}</dd>
        </div>
      ))}
    </dl>
  )
}

function RecentReads({ records }: { records: EmailRecord[] }) {
  return (
    <div className="-mx-5 overflow-x-auto sm:-mx-6">
      <table className="w-full min-w-2xl text-sm">
        <caption className="sr-only">The last {plural(records.length, 'email')}</caption>
        <thead>
          <tr className="border-b border-birch-200 text-left text-xs text-bark-500">
            <th scope="col" className="px-5 pb-3 font-medium sm:px-6">
              Received
            </th>
            <th scope="col" className="pb-3 font-medium">
              From
            </th>
            <th scope="col" className="pb-3 font-medium">
              Looked like
            </th>
            <th scope="col" className="pr-8 pb-3 text-right font-medium">
              How sure
            </th>
            <th scope="col" className="px-5 pb-3 font-medium sm:px-6">
              Then
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-birch-200">
          {records.map((row) => (
            <tr key={row.id}>
              <td className="px-5 py-3 whitespace-nowrap text-bark-500 tabular-nums sm:px-6">
                {when.format(new Date(row.received_at))}
              </td>
              <td className="max-w-56 truncate py-3 pr-4" title={row.sender}>
                {senderName(row.sender)}
              </td>
              <td className="py-3 pr-4 font-medium">
                {row.classification ? CLASSIFICATION_LABELS[row.classification] : 'Not read yet'}
              </td>
              <td className="py-3 pr-8 text-right tabular-nums">
                {row.confidence === null ? '–' : `${Math.round(row.confidence * 100)}%`}
              </td>
              <td className="px-5 py-3 whitespace-nowrap sm:px-6">
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden
                    className="h-2.5 w-2.5 rounded-[3px]"
                    style={{ backgroundColor: OUTCOME_META[row.outcome].hex }}
                  />
                  {OUTCOME_META[row.outcome].label}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
