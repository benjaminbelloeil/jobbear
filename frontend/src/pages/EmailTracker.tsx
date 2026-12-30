import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import Icon, { type IconName } from '../components/Icon'
import { SortScene } from '../components/landing/Scenes'
import SiteFooter from '../components/landing/SiteFooter'
import SiteHeader from '../components/landing/SiteHeader'
import { NAV_LINKS, REPO_URL } from '../components/landing/siteLinks'
import { useCurrency } from '../hooks/useCurrency'
import { usePageTitle } from '../hooks/usePageTitle'
import { useScrollToHash } from '../hooks/useScrollToHash'
import { PASS_PRICES, TRIAL_DAYS } from '../lib/passes'
import { publicPage } from '../seo/pages'

/*
 * A page for people searching "job tracker that reads your emails". Every claim here is
 * something the backend does: integrations/classifier.py (labels), services/email_applications.py
 * (adding applications, known senders), services/calendar.py (dates), services/review_queue.py
 * (when it asks). Change the behaviour, change this page.
 */

const DEMO_URL = import.meta.env.VITE_DEMO_URL
const TITLE = publicPage('/email-job-tracker')?.title ?? 'JobBear'

const SECTIONS = [
  { id: 'updates', label: 'Updates' },
  { id: 'privacy', label: 'Privacy' },
  { id: 'mistakes', label: 'Mistakes' },
  { id: 'compare', label: 'Compare' },
  { id: 'questions', label: 'Questions' },
]

const UPDATES: [email: string, change: string][] = [
  [
    '“We received your application”',
    'Adds the application, with the company, job title and date, if it isn’t there yet.',
  ],
  [
    'A coding test or online assessment',
    'Moves it to OA (online assessment) and looks for the deadline.',
  ],
  ['An interview invitation', 'Moves it to Interviewing and looks for the date and time.'],
  ['A rejection', 'Moves it to Rejected.'],
  ['An offer', 'Moves it to Offer and looks for the date you have to answer by.'],
  ['A job alert or newsletter', 'Changes nothing. Known ones are dropped without being saved.'],
]

const READS = [
  'The emails your forwarding rule sends, and no others',
  'The subject and text, up to 20,000 characters',
  'Calendar invites, for the interview’s date and link',
]
const NEVER_READS = [
  'The rest of your mailbox: JobBear has no access to it',
  'Other attachments, such as offer letters',
  'Your resumes and notes, which never go to the AI',
]

const COMPARE: { label: string; byHand: string; connected: string; jobbear: string }[] = [
  {
    label: 'What it can see',
    byHand: 'Nothing',
    connected: 'Usually your whole mailbox, read-only',
    jobbear: 'Only the emails you forward',
  },
  {
    label: 'Your work per reply',
    byHand: 'Open the sheet, find the row, edit it',
    connected: 'None, when it reads it right',
    jobbear: 'None when it’s sure, one click when it isn’t',
  },
  {
    label: 'Setup',
    byHand: 'None',
    connected: 'Sign in and allow access',
    jobbear: 'One forwarding rule in your email settings',
  },
  {
    label: 'Past emails',
    byHand: 'You type them in',
    connected: 'Often scanned for you',
    jobbear: 'Not included: forwarding only covers new email',
  },
]

const H2 = 'text-3xl font-extrabold leading-[1.08] tracking-tight text-balance sm:text-5xl'
const WRAP = 'mx-auto max-w-360 px-5 sm:px-8 lg:px-12'

/** A phrase in the sample email that JobBear acts on. */
function Mark({ children }: { children: ReactNode }) {
  return (
    <mark className="rounded bg-honey/35 box-decoration-clone px-1 py-0.5 text-bark">
      {children}
    </mark>
  )
}

function Result({ icon, title, children }: { icon: IconName; title: string; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <Icon name={icon} size={18} className="mt-1 shrink-0 text-honey" />
      <div>
        <p className="font-semibold text-birch-50">{title}</p>
        <p className="text-birch-300">{children}</p>
      </div>
    </li>
  )
}

/** One made-up email, and what JobBear writes down from it. */
function EmailExample() {
  return (
    <figure>
      <div className="rounded-panel bg-white p-5 text-bark shadow-[0_30px_60px_-30px_rgba(0,0,0,0.7)] sm:p-7">
        <p className="text-sm text-bark-500">Meridian Maps, recruiting team</p>
        <p className="mt-1 font-display text-xl font-bold">Scheduling your interview</p>
        <div className="mt-4 space-y-3 leading-relaxed">
          <p>Hi Sam,</p>
          <p>
            Thanks for applying to <Mark>Meridian Maps</Mark>. We’d like to{' '}
            <Mark>invite you to a video interview</Mark> for <Mark>Junior Backend Engineer</Mark> on{' '}
            <Mark>Tuesday, January 12, 2027 at 10:00 AM CET</Mark>. Does that work for you?
          </p>
        </div>
      </div>
      <ul className="mt-6 space-y-4 sm:px-7">
        <Result icon="swap" title="Applied → Interviewing">
          The status changes, and this email is saved as the reason.
        </Result>
        <Result icon="calendar" title="Interview, January 12 at 10:00 AM CET">
          The date goes on your JobBear calendar.
        </Result>
      </ul>
      <figcaption className="mt-5 text-sm text-birch-300 sm:px-7">
        An example. The company and email are made up.
      </figcaption>
    </figure>
  )
}

function ReadList({ title, icon, items }: { title: string; icon: IconName; items: string[] }) {
  return (
    <div>
      <h3 className="font-display text-xl font-bold">{title}</h3>
      <ul className="mt-5 space-y-4">
        {items.map((item) => (
          <li key={item} className="flex items-start gap-3 text-lg leading-relaxed">
            <Icon name={icon} size={20} className="mt-1 shrink-0 text-bark-500" />
            {item}
          </li>
        ))}
      </ul>
    </div>
  )
}

function Question({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="border-t border-birch-300 py-7 first:border-t-0 first:pt-0">
      <h3 className="font-display text-xl font-bold">{title}</h3>
      <p className="mt-3 max-w-[68ch] leading-relaxed text-pretty text-bark-700 [&_a]:font-semibold [&_a]:text-bark [&_a]:underline [&_a]:underline-offset-4">
        {children}
      </p>
    </div>
  )
}

export default function EmailTracker() {
  usePageTitle(TITLE)
  useScrollToHash()
  const price = PASS_PRICES[useCurrency()].pass_30.listed

  return (
    <div className="bg-birch">
      <SiteHeader links={SECTIONS} repoUrl={REPO_URL} />

      <main id="main">
        <section className="bg-bark text-birch-50">
          <div
            className={`${WRAP} grid items-center gap-12 py-14 sm:py-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,34rem)] lg:gap-16`}
          >
            <div>
              <h1 className="text-[2.625rem] leading-[1] font-extrabold tracking-[-0.03em] text-balance sm:text-6xl xl:text-7xl">
                The job tracker that reads your emails
              </h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-pretty text-birch-300">
                JobBear reads the emails companies send you about your applications. When one says
                you have an interview, a test, a rejection or an offer, it updates that application
                for you. When it isn’t sure, it asks.
              </p>
              <p className="mt-4 max-w-xl text-lg leading-relaxed text-pretty text-birch-300">
                It works with Gmail, Outlook and any email that can forward, without access to your
                mailbox.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link to="/login?new" className="btn-honey btn-lift btn-lg">
                  Create a free account
                </Link>
                {DEMO_URL && (
                  <a href={DEMO_URL} className="btn-outline-light btn-lg">
                    Try the demo
                  </a>
                )}
              </div>
              <p className="mt-4 text-sm text-birch-300">
                Email reading is free for {TRIAL_DAYS} days, no card needed.
              </p>
            </div>
            <EmailExample />
          </div>
        </section>

        <section id="updates" className="scroll-mt-20">
          <div className={`${WRAP} py-20 sm:py-28`}>
            <h2 className={`${H2} max-w-3xl`}>What each email changes</h2>
            <p className="mt-5 max-w-2xl text-lg leading-relaxed text-bark-700">
              Every change is kept in the application’s history with the email that caused it, so
              you can always see why it happened.
            </p>
            <table className="mt-10 w-full text-left">
              <caption className="sr-only">Emails JobBear recognises and what it does</caption>
              <thead className="max-md:sr-only">
                <tr className="text-sm text-bark-500">
                  <th scope="col" className="w-2/5 pb-3 font-semibold">
                    When this arrives
                  </th>
                  <th scope="col" className="pb-3 font-semibold">
                    JobBear does this
                  </th>
                </tr>
              </thead>
              <tbody>
                {UPDATES.map(([email, change]) => (
                  <tr key={email} className="border-t border-birch-300 align-top max-md:block">
                    <th
                      scope="row"
                      className="font-display text-xl font-bold max-md:block max-md:pt-5 md:py-5 md:pr-8"
                    >
                      {email}
                    </th>
                    <td className="text-lg leading-relaxed text-bark-700 max-md:block max-md:pt-1 max-md:pb-5 md:py-5">
                      {change}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section
          id="privacy"
          className="scroll-mt-20 border-y border-birch-200 bg-birch-50 text-bark"
        >
          <div className={`${WRAP} py-20 sm:py-28`}>
            <h2 className={`${H2} max-w-3xl`}>It reads what you forward, not your mailbox</h2>
            <p className="mt-5 max-w-2xl text-lg leading-relaxed text-pretty text-bark-700">
              Your account gets a private address. You add a rule in Gmail or Outlook that sends job
              emails there, and you choose the words it looks for. Delete the rule and JobBear stops
              getting email.
            </p>
            <div className="mt-12 grid gap-12 md:grid-cols-2 md:gap-16">
              <ReadList title="What it reads" icon="check" items={READS} />
              <ReadList title="What it never reads" icon="x" items={NEVER_READS} />
            </div>
            <p className="mt-12 max-w-2xl leading-relaxed text-bark-700">
              The emails you forward are stored in your account, and an AI from Google or Anthropic
              sorts them on a paid plan. The{' '}
              <Link to="/privacy" className="font-semibold text-bark underline underline-offset-4">
                privacy policy
              </Link>{' '}
              lists every company involved and what it sees.
            </p>
          </div>
        </section>

        <section id="mistakes" className="scroll-mt-20">
          <div
            className={`${WRAP} grid items-center gap-12 py-20 sm:py-28 lg:grid-cols-2 lg:gap-20`}
          >
            <div>
              <h2 className={H2}>When it isn’t sure, it asks you</h2>
              <div className="mt-5 max-w-xl space-y-4 text-lg leading-relaxed text-pretty text-bark-700">
                <p>
                  AI makes mistakes, and a wrong “Rejected” is worse than no update. So the AI says
                  how sure it is about each email. Below 80%, nothing changes: the email waits in
                  your Inbox for a yes or no. You can raise or lower that number in Settings.
                </p>
                <p>
                  It also asks when the sender isn’t the company or a hiring tool it knows, so a
                  stranger can’t reject you with a fake email. And it only adds an application when
                  the company and job title are written in the email.
                </p>
                <p>It can still be sure and wrong. That’s why every change shows its email.</p>
              </div>
            </div>
            <div className="scene">
              <SortScene />
            </div>
          </div>
        </section>

        <section id="compare" className="scroll-mt-20 bg-bark text-birch-50">
          <div className={`${WRAP} py-20 sm:py-28`}>
            <h2 className={`${H2} max-w-3xl`}>Three ways to track replies</h2>
            <p className="mt-5 max-w-2xl text-lg leading-relaxed text-pretty text-birch-300">
              With a few applications, a spreadsheet is enough. Past that, the updates are what
              people stop doing, and that’s the part email can do for you.
            </p>
            <table className="mt-10 w-full table-fixed text-left">
              <caption className="sr-only">
                Tracking by hand, apps connected to your mailbox, and JobBear
              </caption>
              <thead className="max-md:sr-only">
                <tr className="align-bottom">
                  <td className="w-1/5" />
                  <th scope="col" className="pr-6 pb-4 font-display text-lg font-bold">
                    By hand
                  </th>
                  <th scope="col" className="pr-6 pb-4 font-display text-lg font-bold">
                    An app connected to your mailbox
                  </th>
                  <th scope="col" className="pb-4 font-display text-lg font-bold text-honey">
                    JobBear
                  </th>
                </tr>
              </thead>
              <tbody>
                {COMPARE.map((row) => (
                  <tr
                    key={row.label}
                    className="border-t border-birch/15 align-top leading-relaxed max-md:block max-md:py-6"
                  >
                    <th
                      scope="row"
                      className="font-semibold max-md:block max-md:pb-2 max-md:font-display max-md:text-xl md:py-5 md:pr-6"
                    >
                      {row.label}
                    </th>
                    {(
                      [
                        ['By hand', row.byHand],
                        ['Connected app', row.connected],
                        ['JobBear', row.jobbear],
                      ] as const
                    ).map(([way, text]) => (
                      <td
                        key={way}
                        className={`max-md:block max-md:py-1 md:py-5 md:pr-6 ${way === 'JobBear' ? 'text-birch-50' : 'text-birch-300'}`}
                      >
                        <span className="font-semibold md:hidden">{way}: </span>
                        {text}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section id="questions" className="scroll-mt-20">
          <div
            className={`${WRAP} grid gap-10 py-20 sm:py-28 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:gap-20`}
          >
            <h2 className={H2}>Questions people ask</h2>
            <div>
              <Question title="Is it free?">
                Tracking by hand is free with no time limit. Reading email and sending your
                follow-ups are free for {TRIAL_DAYS} days, then need a pass, from {price} for 30
                days. A pass ends on its own unless you turn on renewal.{' '}
                <Link to="/#pricing">See the passes</Link>.
              </Question>
              <Question title="Does it work with Outlook?">
                Yes. JobBear shows the steps for Gmail and Outlook, with the words to paste. Other
                providers work too, if they can forward email to another address.
              </Question>
              <Question title="Can it send or delete my emails?">
                Forwarding gives it only a copy, so it can’t delete or change anything in your
                mailbox. With a pass it can send your follow-ups, only if you connect your Gmail for
                that, and only the ones you confirm.
              </Question>
              <Question title="Will it find applications I already sent?">
                Not from old emails, because forwarding only covers new ones. You can add those by
                hand or import them from a Notion export. After that, new replies update them.
              </Question>
              <Question title="Can I run it myself?">
                Yes. JobBear is <a href={REPO_URL}>open source</a>. On your own computer or server
                it is free, uses your own AI key, and can also connect to Gmail directly with
                read-only access.
              </Question>
              <Question title="Is every update right?">
                No. AI misreads some emails, and job emails are often vague. JobBear asks when it’s
                unsure and shows the email behind every change, so a mistake is easy to spot.
              </Question>
            </div>
          </div>
        </section>

        <section className="bg-honey text-bark">
          <div
            className={`${WRAP} flex flex-wrap items-center justify-between gap-x-12 gap-y-8 py-16 sm:py-20`}
          >
            <h2 className={`${H2} max-w-2xl`}>Let the next reply update itself.</h2>
            <Link to="/login?new" className="btn-primary btn-lift btn-lg">
              Create a free account
            </Link>
          </div>
        </section>
      </main>

      <SiteFooter links={NAV_LINKS} repoUrl={REPO_URL} away />
    </div>
  )
}
