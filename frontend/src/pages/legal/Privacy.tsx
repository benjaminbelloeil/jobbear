import { Link } from 'react-router-dom'

import { REPO_URL } from '../../components/landing/siteLinks'
import AiReads from '../../components/legal/AiReads'
import Fact from '../../components/legal/Fact'
import LegalPage, { type LegalSection } from '../../components/legal/LegalPage'
import { aiReads, LEGAL } from './legal'

/**
 * Keep every sentence true to the code. Where each claim comes from:
 * - what is stored: backend/app/models, services/email_intake.py
 * - what the AI gets: integrations/classifier.py and services/email_intake.py ai_text (see AiReads)
 * - export and delete: services/account.py
 * - crash reports: integrations/error_tracking.py, src/errorTracking.ts
 * - waitlist: worker/waitlist.ts
 * A new service that sees user data must be added to COMPANIES.
 * PrivacyEs.tsx is the same page in Spanish: change both together.
 */

const COMPANIES = [
  {
    name: 'Railway',
    does: 'Runs the app and its database',
    sees: 'everything in your account, plus server logs',
  },
  {
    name: 'Cloudflare',
    does: 'Serves the website, counts visits, receives forwarded email, stores the waitlist and encrypted backups',
    sees: 'emails as they pass through, waitlist entries, your IP address, and which pages are opened',
  },
  {
    name: 'Google (Gemini API)',
    does: 'AI that sorts your emails',
    sees: aiReads().en,
  },
  {
    name: 'Anthropic (Claude API)',
    does: 'AI that sorts your emails when we use it instead of Gemini',
    sees: aiReads().en,
  },
  {
    name: 'Google (sign-in)',
    does: 'Tells us who you are, only if you choose “Continue with Google”',
    sees: 'that you signed in to JobBear. It gives us your email address, name and Google account number, and we keep the email and number. We can’t see your Gmail',
  },
  {
    name: 'Google (Gmail)',
    does: 'Sends the emails you confirm, only if you connect your Gmail',
    sees: 'each email you send from JobBear, with the resume you attach. It gives us your email address and a key that can only send. We can’t read your Gmail',
  },
  {
    name: 'Microsoft (Outlook)',
    does: 'Sends the emails you confirm, only if you connect your Outlook',
    sees: 'each email you send from JobBear, with the resume you attach. It gives us your email address and a key that can only send. We can’t read your Outlook',
  },
  {
    name: 'Apple (iCloud) or Yahoo',
    does: 'Send the emails you confirm, only if you connect that mailbox where JobBear offers it',
    sees: 'each email you send from JobBear, with the resume you attach. You give us an app password you made there. It could also open your mailbox, but we use it only to send',
  },
  {
    name: 'Companies you write to',
    does: 'Receive the emails you send them. JobBear also opens their public website to look for a contact address',
    sees: 'the email you confirmed, from your own address. A website sees a visit from our server, with nothing about you',
  },
  {
    name: 'Resend',
    does: 'Sends sign-in emails and renewal reminders',
    sees: 'your email address and what those emails say',
  },
  {
    name: 'Polar',
    does: 'Sells passes and handles payment, tax and invoices',
    sees: 'your email address, account number and payment details, and your IP address when you open the payment page',
  },
  {
    name: 'Sentry',
    does: 'Collects crash reports, when they are turned on',
    sees: 'the error and where in the code it happened, without email text or sign-in links',
  },
  {
    name: 'Google Fonts',
    does: 'Delivers the two fonts on this site',
    sees: 'your IP address and browser type',
  },
  {
    name: 'Microsoft (Outlook)',
    does: 'Holds the support inbox',
    sees: 'what you write to support',
  },
  {
    name: 'Linear',
    does: 'Keeps the list of support requests',
    sees: 'what you write to support, with your name and email address',
  },
  {
    name: 'Greenhouse, Lever, Ashby, Workable and SmartRecruiters',
    does: 'Job sites where JobBear looks for the description of a job you applied to',
    sees: 'the company and the job title, or the posting asked for, from our server, with nothing about you',
  },
]

const contact = <a href={`mailto:${LEGAL.contact}`}>{LEGAL.contact}</a>

const SECTIONS: LegalSection[] = [
  {
    id: 'who',
    title: 'Who this covers',
    body: (
      <>
        <p>
          This policy covers jobbear.org, including its app and demo. It is run by{' '}
          <Fact value={LEGAL.operator} missing="legal name" />,{' '}
          <Fact value={LEGAL.address} missing="postal address" />, who is responsible for your data
          (the “controller”). Write to {contact} about anything here.
        </p>
        <p>
          JobBear is open source, so other people can run their own copy. If you use a copy at
          another address, whoever runs it is responsible for your data, not us.
        </p>
      </>
    ),
  },
  {
    id: 'what-we-keep',
    title: 'What JobBear keeps',
    body: (
      <>
        <ul>
          <li>
            <strong>Your account:</strong> your email address, your name if you add it, when you
            signed up and last signed in, which of our links brought you (such as “reddit”), your
            settings, your time zone (as your browser reports it), and your private forwarding
            address.
          </li>
          <li>
            <strong>Your job search:</strong> the companies, applications, notes and status history
            you enter, import, or get from email, plus the job descriptions and resumes (PDF) you
            save. Resumes and job descriptions are never sent to the AI.
          </li>
          <li>
            <strong>Emails you forward:</strong> sender, reply-to address, subject, date, text,
            links, and what the AI decided. If a calendar invite is attached, JobBear reads it and
            keeps the event’s title, time and links, not the file. Other attachments are never read
            or kept. Interview dates and deadlines in the text are read by JobBear’s own code, not
            the AI. Known job alerts and newsletters, and senders you block, are dropped without
            being saved.
          </li>
          <li>
            <strong>Emails you send from JobBear:</strong> who it went to, the subject and the time,
            but not the text. If you connect your Gmail or Outlook, we keep its address and an
            encrypted key that can only send. For iCloud or Yahoo, we keep its address and your app
            password, encrypted. We delete them when you disconnect the mailbox or delete your
            account. Nothing is sent until you confirm it. For each company we also keep the contact
            address you typed or that JobBear found on its website.
          </li>
          <li>
            <strong>Payments:</strong> which pass you bought, when, the amount, any refund, and
            whether automatic renewal is on. Your card details go to Polar and never reach JobBear.
          </li>
          <li>
            <strong>Sign-in requests:</strong> the email address typed in and the time, to limit how
            many emails one address can be sent. The link itself is stored only in scrambled form.
          </li>
          <li>
            <strong>The waitlist:</strong> your email address, the pass you picked and the date.
          </li>
          <li>
            <strong>Server logs:</strong> technical records that can include your IP address, the
            page requested, and the subject line of an email that was sorted. Never the email’s
            text.
          </li>
        </ul>
        <p>
          Forwarded emails also contain other people’s details, such as a recruiter’s name and
          address. JobBear uses them only to keep your applications up to date.
        </p>
        <p>
          JobBear never asks for sensitive data, such as your health, beliefs or ethnic origin.
          Please don’t forward emails or write notes that contain it.
        </p>
      </>
    ),
  },
  {
    id: 'ai',
    title: 'What the AI reads',
    body: (
      <>
        <AiReads lang="en" />
        <p>
          If the AI is sure enough, JobBear changes that application’s status by itself, or adds the
          application when the email confirms you applied. Otherwise the email waits in your inbox
          for you to decide. You choose how sure it must be in Settings, and you can change any
          status by hand.
        </p>
        <p>
          We use Google’s Gemini API or Anthropic’s Claude API. Customers’ emails only go through
          paid plans. On those, <a href={LEGAL.googleAiTerms}>Google</a> doesn’t use what we send to
          improve its products, and <a href={LEGAL.anthropicTerms}>Anthropic</a> doesn’t train its
          models on it. JobBear doesn’t train any AI on your data.
        </p>
      </>
    ),
  },
  {
    id: 'why',
    title: 'Why we use it',
    body: (
      <>
        <p>
          These are the reasons we use your data, each with its legal basis. Only the waitlist needs
          a separate consent. The rest is needed to run JobBear for you, except knowing which of our
          links brought you: write to us and we’ll erase it.
        </p>
        <ul>
          <li>
            <strong>To run the service you signed up for:</strong> your account, applications,
            forwarded emails, emails you send, AI sorting, passes and renewal reminders (contract).
          </li>
          <li>
            <strong>To know which of our links bring people:</strong> the link you signed up from
            (legitimate interest).
          </li>
          <li>
            <strong>To keep it working and safe:</strong> logs, crash reports and sign-in limits
            (legitimate interest).
          </li>
          <li>
            <strong>To tell you when hosting opens:</strong> the waitlist (your consent, which you
            can withdraw by writing to us).
          </li>
          <li>
            <strong>To meet tax and accounting rules:</strong> payment records (legal obligation).
          </li>
        </ul>
        <p>We don’t sell your data, show ads, or track you across other websites.</p>
      </>
    ),
  },
  {
    id: 'companies',
    title: 'Companies that handle it',
    body: (
      <>
        <p>JobBear relies on these companies. Each gets only what its job needs.</p>
        <dl className="divide-y divide-birch-300 border-y border-birch-300">
          {COMPANIES.map((company) => (
            <div key={company.name} className="py-4 sm:grid sm:grid-cols-[11rem_1fr] sm:gap-6">
              <dt className="font-semibold text-bark">{company.name}</dt>
              <dd>
                {company.does}.
                <span className="mt-1 block">
                  <strong>Sees:</strong> {company.sees}.
                </span>
              </dd>
            </div>
          ))}
        </dl>
        <p>
          Some of them work outside your country, including in the United States. Polar is the
          seller of your pass, so it also handles your payment data under its own privacy policy. By
          making an account you accept that these companies get what’s listed, because JobBear can’t
          run without it. We share data with anyone else only if the law requires it.
        </p>
        <p>
          <strong>What we get from Google:</strong> JobBear’s use of information received from
          Google APIs will adhere to the{' '}
          <a href={LEGAL.googleUserData}>Google API Services User Data Policy</a>, including the
          Limited Use requirements. We use your Gmail connection only to send the emails you
          confirm. We never sell what Google gives us, or use it for ads or to train AI.
        </p>
      </>
    ),
  },
  {
    id: 'how-long',
    title: 'How long we keep it',
    body: (
      <>
        <ul>
          <li>
            <strong>Your account and everything in it</strong> stays until you delete it. That
            includes after a trial or pass ends, so you can still read and export it.
          </li>
          <li>
            <strong>When you delete your account,</strong> it is removed from the live database
            right away and can’t be brought back. Encrypted backups are deleted after 30 days, and
            logs last until they are replaced.
          </li>
          <li>
            <strong>Polar keeps invoices</strong> for as long as tax law requires, even after you
            delete your JobBear account.
          </li>
          <li>
            <strong>Waitlist entries, and sign-in requests without an account,</strong> stay until
            you ask us to remove them or we no longer need them.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'your-choices',
    title: 'Your choices and rights',
    body: (
      <>
        <p>
          In the app, <Link to="/settings?tab=account">Settings</Link> lets you download everything
          in your account as one file, or delete your account. You can also stop forwarding, block a
          sender or disconnect your mailbox at any time.
        </p>
        <p>
          You can ask us for a copy of your data, to correct it, to delete it, or to stop using it
          in some way (in Mexico, your ARCO rights). You can also ask us to move it elsewhere, or
          take back a consent you gave. Write to {contact} from the email address on your account
          and say what you want. If you write from another address, we’ll first check that it’s you.
          We’ll answer, and do it if the law gives you that right, within 20 days.
        </p>
        <p>
          If you’re not happy with the answer, you can complain to the data protection authority. In
          Mexico that is the Secretaría Anticorrupción y Buen Gobierno. Elsewhere, it’s the
          authority where you live.
        </p>
      </>
    ),
  },
  {
    id: 'cookies',
    title: 'Cookies, visit counts and browser storage',
    body: (
      <>
        <p>
          JobBear sets no cookies. To see how many people visit and which pages they open, it uses
          Cloudflare Web Analytics, which sets no cookies and keeps nothing in your browser. For
          each page you open, it sends Cloudflare the page’s address (without anything after a “?”,
          so never a sign-in code), the site you came from, your country, your type of device,
          browser and system, and how fast the page loaded. We only see totals, not who you are, for
          up to six months. A content blocker stops it, and JobBear works the same without it.
        </p>
        <p>
          JobBear also keeps a few things in your browser’s own storage: your sign-in, whether to
          keep you signed in, how you last signed in (with your email address if you chose to stay
          signed in), layout choices such as a collapsed sidebar, which email provider you write
          from, which notices you closed, and, until you close the tab, which of our links brought
          you. Polar’s checkout pages may set their own cookies.
        </p>
        <p>
          If you use the JobBear browser extension, it reads a page when you click it: the job’s
          link, title, company, location and description. On LinkedIn and Indeed it takes only the
          link, the tab’s title and text you highlighted yourself, also when you open another job in
          the same tab. If you turn it on, it also reads the company’s page that opens when you
          press Apply; Chrome asks you to allow this for all websites, but it reads only pages
          opened from the job’s tab. It connects to your account when you are signed in to JobBear
          in the same browser. Then your click also saves the job to your account, if the page names
          the title and company; otherwise it is saved when you press Save. To check whether you
          already saved it and to look for a missing description on the company’s job board, it
          sends us the job’s link, title, company and location. A description found later is added
          to the saved job. It keeps your JobBear address and a key that can only add jobs, check
          for saved ones and undo one it just added; we store a scrambled copy (a hash) of the key,
          never the key itself. You can disconnect it in its settings or in yours.
        </p>
      </>
    ),
  },
  {
    id: 'security',
    title: 'How it’s protected',
    body: (
      <p>
        Data travels over encrypted connections, you sign in to JobBear without a password, and each
        account can only open its own data. No service is perfectly safe. If a breach puts you at
        risk, we’ll tell you. To report a weakness, see our{' '}
        <a href={`${REPO_URL}/blob/main/.github/SECURITY.md`}>security page</a>.
      </p>
    ),
  },
  {
    id: 'changes',
    title: 'Age and changes',
    body: (
      <>
        <p>JobBear is for people aged 18 or over.</p>
        <p>
          If we change something important here, such as a new company that sees your email, we’ll
          email account holders at least {LEGAL.noticeDays} days before. Every past version is
          public in <a href={REPO_URL}>the source code</a>.
        </p>
      </>
    ),
  },
]

export default function Privacy() {
  return (
    <LegalPage
      title="Privacy policy"
      updated={LEGAL.privacyUpdated}
      summary={
        <>
          <p>
            JobBear keeps your applications and the job emails you forward, so it can track your
            search. An AI reads {LEGAL.aiReadsWholeEmail ? '' : 'the start of '}each email to sort
            it.
          </p>
          <p>
            Your data isn’t sold or used for ads. You can download it or delete it all, whenever you
            like.
          </p>
        </>
      }
      sections={SECTIONS}
    />
  )
}
