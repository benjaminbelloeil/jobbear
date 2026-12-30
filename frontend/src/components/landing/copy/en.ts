import { PRICE_NOTE } from '../../../lib/currency'
import { TRIAL_DAYS } from '../../../lib/passes'
import { NAV_LINKS } from '../siteLinks'
import type { LandingCopy } from './types'

const PASS_FEATURES = [
  'JobBear reads replies and updates your applications',
  'Send follow-ups from your own Gmail, without leaving JobBear',
  'AI included, no key needed',
  'Your own address to forward job emails to',
  'Updates and backups handled for you',
  `Try it free for ${TRIAL_DAYS} days, no card`,
  'When it ends, keep tracking by hand for free',
]
const SHORT_SEARCH = 'For a short, focused search. Nothing to install.'

/** Change es.ts together with this: same facts, same promises. */
export const en: LandingCopy = {
  lang: 'en',
  home: '/',
  otherLanguage: { path: '/es', lang: 'es', short: 'ES', label: 'Español' },
  nav: NAV_LINKS,
  startFree: 'Start free',
  signIn: 'Sign in',
  header: { label: 'Site', openMenu: 'Open menu', closeMenu: 'Close menu' },
  hero: {
    headline: ['Find out what’s', 'actually getting', 'you replies.'],
    lead: 'Not a job board, and not another spreadsheet.',
    body: 'JobBear is a job application tracker that reads your recruiter emails, updates every application’s status on its own, and shows which channels actually get you replies.',
    seeHow: 'See how it works',
    note: `No card needed. Track by hand for free, and try the email features free for ${TRIAL_DAYS} days.`,
  },
  demo: {
    summary:
      'Example: an interview email arrives in your inbox, JobBear reads it as an interview invite, and in your JobBear tracker the application moves from Applied to Interviewing on its own.',
    replay: 'Replay',
    says: ['', 'Mail!', 'Reading…', 'An interview!', 'To your tracker…', 'Updated it for you.'],
    stations: ['Your inbox', 'The bear reads', 'Your tracker'],
    inbox: 'Inbox',
    oneNew: '1 new',
    upToDate: 'Up to date',
    now: 'now',
    subject: { before: 'Can we ', middle: 'schedule an interview', after: '?' },
    preview: 'The team loved your application. Are you free next week?',
    verdict: 'Interview invite',
    oldMail: [
      ['Northwind Labs', 'Your coding assessment', 'Tue'],
      ['Halcyon Data', 'Thanks for applying', 'Mon'],
      ['Tidepool', 'We received your application', 'Sep 28'],
    ],
    tracker: 'JobBear · Applications',
    active: '3 active',
    role: 'Data Engineer Intern',
    applied: 'Applied',
    interviewing: 'Interviewing',
    otherApps: {
      assessment: ['Backend Intern', 'Assessment'],
      applied: ['Software Engineer', 'Applied'],
    },
    moved: 'Moved to Interviewing from the email',
  },
  sure: (percent) => `${percent}% sure`,
  compare: {
    title: 'Not a job board. Not another spreadsheet.',
    body: 'Job boards help you find roles. Spreadsheets only know what you type into them. JobBear starts once you’ve applied, and keeps every application up to date from the emails recruiters send you.',
    caption: 'Job boards, spreadsheet trackers and JobBear compared',
    moment: 'Moment',
    boards: 'Job boards',
    sheets: 'Spreadsheets',
    rows: [
      [
        'What it’s for',
        'Finding roles and sending applications',
        'Whatever list you build and keep up yourself',
        'Following every application after you send it',
      ],
      [
        'A recruiter emails you',
        'The reply goes to your inbox; the board never sees it',
        'You read it, then edit the row by hand',
        'It reads the email and updates the status for you',
      ],
      [
        'Following up',
        'Up to you to find the address and write',
        'You keep the dates, then write each email yourself',
        'Written for you when it’s due. With a pass, sent from your own Gmail once you confirm',
      ],
      [
        'Seeing what happened',
        'Usually just “Applied”, with little after that',
        'Only the latest value, unless you log every change',
        'Every status change, with the email that caused it',
      ],
      [
        'Knowing what works',
        'No view of which channels get replies',
        'Possible, if you build the formulas and pivot tables',
        'Reply and interview rates per source, built in',
      ],
      [
        'Where your data lives',
        'On the job board’s servers',
        'In whichever file or drive you keep it',
        'In your JobBear account, or on your own machine if you self-host',
      ],
    ],
  },
  how: {
    title: 'How it works',
    body: 'Five steps from a pile of recruiter emails to knowing where to spend your week.',
    emailLink: 'More about the email part',
    step: (n) => `Step ${n}`,
    steps: [
      [
        'Add what you applied to',
        'Paste the role and where you found it, or import your Notion export. Every application starts as Applied, and its source is recorded so you can compare channels later.',
      ],
      [
        'Point JobBear at your inbox',
        'Forward your job emails to your private JobBear address, from any provider. JobBear sees only what you forward, never deletes anything, and sends an email only when you confirm it.',
      ],
      [
        'The bear sorts every reply',
        'When the model is sure, the status changes and the email is logged as the reason. When it isn’t, the email waits in your Inbox for a yes or no.',
      ],
      [
        'Follow up without leaving JobBear',
        'When a company goes quiet, the follow-up is already written. With a pass, you check it, confirm once, and it goes out from your own Gmail with your resume. Replies come to you.',
      ],
      [
        'See what’s actually getting replies',
        'Reply rates per channel and one plain finding you can act on this week. It names a winner only when the numbers back it up, and you can share it as an image with no company names.',
      ],
    ],
  },
  scenes: {
    newApplication: 'New application',
    apps: [
      ['Northwind Labs', 'Backend Engineer Intern', 'Referral'],
      ['Halcyon Data', 'Software Engineer, New Grad', 'LinkedIn'],
      ['Tidepool', 'Junior Backend Developer', 'Company site'],
    ],
    via: (role, source) => `${role}, via ${source}`,
    importAll: 'Or import everything from a Notion export in one go.',
    emails: [
      'Next steps for your application',
      'Scheduling your interview',
      'An update on your application',
    ],
    emailsRead: '3 emails read',
    readOnly: 'only what you forward',
    sureSubject: '“Scheduling your interview”',
    movedTo: 'Meridian Maps moved to',
    automatically: 'automatically',
    unsureSubject: '“Quick question about your availability”',
    unsure: 'Not sure enough, so it waits in your Inbox for a yes or no.',
    ready: 'Ready',
    sent: 'Sent',
    sendQuestion: 'Send 2 emails from sam@gmail.example?',
    withResume: 'With your resume',
    sendYes: 'Yes, send 2 emails',
    bySource: 'Got a response, by source',
    sources: [
      ['Referral', 75],
      ['Company site', 25],
      ['LinkedIn', 16],
      ['Job board', 11],
    ],
    finding: 'You hear back more from referrals than from LinkedIn.',
    advice: 'So this week: ask for two more referrals.',
  },
  preview: {
    title: 'Your whole search on one screen.',
    body: 'The real dashboard, filled with sample data: replies by channel, weekly volume, and the applications going quiet.',
    sampleData: 'Sample data',
  },
  why: {
    title: 'Built from what job seekers complain about.',
    body: 'We read reviews of popular AI job tools and built for the problems that kept coming up.',
    whatWeDo: 'What JobBear does: ',
    // Each row answers a complaint theme in docs/replica/feedback.md (paraphrased, not quoted).
    answers: [
      {
        heard: 'Hundreds of applications, a handful of interviews, and no idea why.',
        answer:
          'Reply and interview rates per channel, so you know where to spend your week. When there isn’t enough data to be sure, JobBear says it’s too early to tell.',
      },
      {
        heard: 'The AI confidently gets things wrong.',
        answer:
          'JobBear only acts alone when the model is sure. Anything below your threshold waits in your inbox for a yes or no.',
      },
      {
        heard: 'Am I being ghosted, or is it just slow?',
        answer:
          'A quiet counter on every application, a follow-up written for you when it’s time to ask, and an automatic “ghosted” after 21 days of silence, logged so you can undo it.',
      },
      {
        heard: 'Duplicate, expired and phantom listings.',
        answer: 'JobBear doesn’t list jobs at all. It tracks the ones you chose to apply to.',
      },
      {
        heard: 'Too expensive, prices go up, and cancelling is hard.',
        answer:
          'Self-hosting is free. The hosted pass ends on its own. It only renews if you turn that on, and you can cancel any time.',
      },
    ],
  },
  ai: {
    title: 'Use your own AI key, or let us bring it.',
    body: 'Run JobBear yourself with a key from Anthropic or Google, and pay them cents of usage. On a hosted pass, the AI is included.',
    facts: [
      'Your key stays on your own server. We never see it.',
      'Only an email’s subject and text go to the model, never attachments.',
      'Switch between them whenever you like. Your history stays put.',
    ],
    providers: 'AI providers JobBear works with',
    by: 'by',
    confidence: 'Confidence',
    aboveThreshold: 'Above your threshold, so it moved the card on its own.',
  },
  pricing: {
    title: 'Track by hand for free. A pass does the email.',
    body: 'A free account has the whole tracker, with no time limit. Add a pass for the 30 or 90 days you’re searching: JobBear updates it from your email and sends your follow-ups from your own Gmail. It ends on its own unless you choose to renew it. Or run everything yourself, for free.',
    demo: 'Try the demo, no sign-up',
    bestValue: 'Best value',
    price: (amount) => amount,
    priceLabel: (founding, listed, days) =>
      `Founding price ${founding}, regular price ${listed}, for ${days} days.`,
    forDays: (days) => `for ${days} days`,
    passes: {
      pass_30: { blurb: { usd: SHORT_SEARCH, mxn: SHORT_SEARCH }, features: PASS_FEATURES },
      pass_90: {
        blurb: {
          usd: 'Most searches run longer than a month. Under $7 a month at the founding price.',
          mxn: 'Most searches run longer than a month. Under MX$110 a month at the founding price.',
        },
        features: ['Pause it twice and keep your days', ...PASS_FEATURES],
      },
    },
    selfHosted: {
      title: 'Self-hosted',
      forever: 'free, forever',
      body: 'Run it on your own machine or server with Docker.',
      features: [
        'Tracker, dashboard and channel stats',
        'Status updates from recruiter email',
        'Your own Claude or Gemini key',
        'Gmail, or forwarding from any provider',
        'Follow-ups sent from your own Gmail',
        'You run updates and backups',
      ],
      guide: 'Self-hosting guide',
    },
    founding: 'The founding price is for the first 50 buyers, on their first pass.',
    note: PRICE_NOTE,
  },
  install: {
    title: 'Rather run it yourself?',
    body: {
      before: 'JobBear is open source. Run the whole app with Docker and your own AI key. The ',
      middle: 'self-hosting guide',
      after: ' covers the settings.',
    },
    label: 'Install commands',
    copy: 'Copy',
    copied: 'Copied',
    copiedStatus: 'Install commands copied',
  },
  final: {
    title: 'Stop guessing where your applications went.',
    body: `Track by hand for free, or forward your job emails and let the bear read them, free for ${TRIAL_DAYS} days.`,
    runIt: 'Run it yourself',
    bearAwake: 'The JobBear bear waving hello',
    bearAsleep: 'The JobBear bear, asleep',
  },
  footer: {
    about:
      'An open-source job application tracker that reads your recruiter email, so you know which applications actually work.',
    homePage: 'Home page',
    pageSections: 'Page sections',
    onThisPage: 'On this page',
    emailReading: 'How email reading works',
    project: 'Project',
    source: 'Source on GitHub',
    license: 'License (AGPL-3.0)',
    contributing: 'Contributing',
    security: 'Security',
    contact: 'Contact',
    freeToSelfHost: 'Free to self-host, licensed under AGPL-3.0.',
    privacy: { label: 'Privacy', path: '/privacy' },
    terms: { label: 'Terms', path: '/terms' },
  },
}
