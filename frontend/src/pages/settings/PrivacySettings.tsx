import { Link } from 'react-router-dom'

import Icon, { type IconName } from '../../components/Icon'
import Panel from '../../components/Panel'
import { useIsHosted } from '../../hooks/useBilling'

const REPO_URL = 'https://github.com/benjaminbelloeil/jobbear'

/**
 * Settings → Privacy: what happens to a forwarded email, in plain words. No switches:
 * everything here is how JobBear always works. Keep it true to the code
 * (services/email_intake.py for what is stored, integrations/classifier.py for the AI).
 */
export default function PrivacySettings() {
  const { hosted } = useIsHosted()
  const facts: { icon: IconName; title: string; detail: string }[] = [
    {
      icon: 'mail',
      title: 'What JobBear stores',
      detail:
        'The emails you forward: sender, subject, text and links. Attachments are dropped, and job alerts and newsletters aren’t kept.',
    },
    {
      icon: 'sparkle',
      title: 'What the AI reads',
      detail:
        'The subject and the first 500 characters, to tell a rejection from an interview. Never the rest of the email, your notes or your other applications.',
    },
    {
      icon: 'lock',
      title: 'Who else sees it',
      detail: hosted
        ? 'No other user. Your forwarding address is random and private, and only your account can open what lands in it.'
        : 'It stays on the server you run, apart from what the AI provider you chose reads.',
    },
  ]
  return (
    <div className="grid max-w-4xl items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Panel title="What happens to your email" icon="shield">
        <dl className="divide-y divide-birch-200">
          {facts.map((fact) => (
            <div key={fact.title} className="flex gap-3 py-4 first:pt-0 last:pb-0">
              <Icon name={fact.icon} size={18} className="mt-0.5 shrink-0 text-bark-500" />
              <div>
                <dt className="text-sm font-semibold">{fact.title}</dt>
                <dd className="mt-0.5 text-sm leading-relaxed text-bark-700">{fact.detail}</dd>
              </div>
            </div>
          ))}
        </dl>
      </Panel>
      <Panel title="It’s your data" icon="download">
        <p className="text-sm leading-relaxed text-bark-700">
          Download a copy of everything, or delete your account and all of it, whenever you like.
        </p>
        <Link to="/profile#data" className="btn-soft mt-4">
          Export or delete
        </Link>
        <p className="mt-5 border-t border-birch-200 pt-4 text-sm leading-relaxed text-bark-500">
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
        </p>
      </Panel>
    </div>
  )
}
