import type { Currency } from '../../../lib/currency'
import type { PassKind } from '../../../types'
import type { NavLink } from '../SiteHeader'

type Three<T> = [T, T, T]
type Five<T> = [T, T, T, T, T]
type Six<T> = [T, T, T, T, T, T]

/** A sentence with one part marked or linked in the middle. */
export interface Split {
  before: string
  middle: string
  after: string
}

/**
 * Every word on the landing page. The layout exists once (pages/Landing.tsx) and each language
 * is one object of this type, so a line missing from a translation is a type error. Lists drawn
 * next to a fixed set of icons are tuples, for the same reason.
 */
export interface LandingCopy {
  lang: 'en' | 'es'
  /** This page's address, also used by the logo. */
  home: string
  /** The same page in the other language. */
  otherLanguage: { path: string; lang: 'en' | 'es'; short: string; label: string }
  nav: NavLink[]
  startFree: string
  signIn: string
  header: { label: string; openMenu: string; closeMenu: string }
  hero: {
    headline: string[]
    lead: string
    body: string
    seeHow: string
    note: string
    /** Said before anyone signs up, when the app isn't in this page's language. */
    appLanguage?: string
  }
  demo: {
    summary: string
    replay: string
    says: string[]
    stations: Three<string>
    inbox: string
    oneNew: string
    upToDate: string
    now: string
    subject: Split
    preview: string
    verdict: string
    oldMail: [from: string, subject: string, when: string][]
    tracker: string
    active: string
    role: string
    applied: string
    interviewing: string
    otherApps: {
      assessment: [role: string, status: string]
      applied: [role: string, status: string]
    }
    moved: string
  }
  sure: (percent: number) => string
  compare: {
    title: string
    body: string
    caption: string
    moment: string
    boards: string
    sheets: string
    rows: Six<[moment: string, board: string, sheet: string, bear: string]>
  }
  how: {
    title: string
    body: string
    emailLink: string
    step: (n: number) => string
    steps: Five<[title: string, body: string]>
  }
  scenes: {
    newApplication: string
    apps: [company: string, role: string, source: string][]
    via: (role: string, source: string) => string
    importAll: string
    emails: string[]
    emailsRead: string
    readOnly: string
    sureSubject: string
    movedTo: string
    automatically: string
    unsureSubject: string
    unsure: string
    ready: string
    sent: string
    sendQuestion: string
    withResume: string
    sendYes: string
    bySource: string
    sources: [source: string, rate: number][]
    finding: string
    advice: string
  }
  preview: { title: string; body: string; sampleData: string }
  why: {
    title: string
    body: string
    whatWeDo: string
    answers: { heard: string; answer: string }[]
  }
  ai: {
    title: string
    body: string
    facts: Three<string>
    providers: string
    by: string
    confidence: string
    aboveThreshold: string
  }
  pricing: {
    title: string
    body: string
    demo: string
    bestValue: string
    price: (amount: string, currency: Currency) => string
    priceLabel: (founding: string, listed: string, days: number) => string
    forDays: (days: number) => string
    passes: Record<PassKind, { blurb: Record<Currency, string>; features: string[] }>
    selfHosted: { title: string; forever: string; body: string; features: string[]; guide: string }
    founding: string
    note: Record<Currency, string>
  }
  install: {
    title: string
    body: Split
    label: string
    copy: string
    copied: string
    copiedStatus: string
  }
  final: { title: string; body: string; runIt: string; bearAwake: string; bearAsleep: string }
  footer: {
    about: string
    homePage: string
    pageSections: string
    onThisPage: string
    emailReading: string
    project: string
    source: string
    license: string
    contributing: string
    security: string
    contact: string
    freeToSelfHost: string
    privacy: { label: string; path: string }
    terms: { label: string; path: string }
  }
}
