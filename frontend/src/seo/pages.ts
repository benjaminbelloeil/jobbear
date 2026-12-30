/**
 * What search engines get for each address. The build writes one HTML file per public page
 * (scripts/prerender.ts), with the title and description below. Everything else in the app
 * needs a sign-in, so it gets an empty page that asks search engines not to list it.
 */
export const SITE_URL = 'https://jobbear.org'

export interface PublicPage {
  path: string
  title: string
  /** The two lines under the title in search results: about 150 characters. */
  description: string
  lang: 'en' | 'es'
  /** The same page in the other language, if there is one. */
  translation?: string
  /** False when the page's text depends on the visitor, so it can't be written ahead. */
  prerender: boolean
}

export const PUBLIC_PAGES: readonly PublicPage[] = [
  {
    path: '/',
    title: 'JobBear: the job application tracker that reads your email',
    description:
      'JobBear reads your recruiter emails, updates each application for you and shows which channels get you replies. Open source. Free to track by hand or self-host.',
    lang: 'en',
    translation: '/es',
    prerender: true,
  },
  {
    path: '/es',
    title: 'JobBear: seguimiento de postulaciones que lee tu correo',
    description:
      'Lleva el control de tus postulaciones de trabajo. JobBear lee los correos de los reclutadores y te muestra qué canales te dan respuestas. Empieza gratis.',
    lang: 'es',
    translation: '/',
    prerender: true,
  },
  {
    path: '/email-job-tracker',
    title: 'A job tracker that reads your emails: how it works · JobBear',
    description:
      'Forward your job emails from Gmail or Outlook. JobBear spots interviews, rejections and offers, updates each application, and asks when it isn’t sure.',
    lang: 'en',
    prerender: true,
  },
  {
    path: '/login',
    title: 'Sign in or create a free account · JobBear',
    description:
      'Sign in to JobBear or create a free account to track your job applications. No password needed: use Google or a link sent to your email.',
    lang: 'en',
    prerender: false,
  },
  {
    path: '/privacy',
    title: 'Privacy policy · JobBear',
    description:
      'What JobBear stores, which parts of your job emails the AI reads, who else handles your data, and how to export or delete everything.',
    lang: 'en',
    translation: '/privacidad',
    prerender: true,
  },
  {
    path: '/terms',
    title: 'Terms of service · JobBear',
    description:
      'The terms for using JobBear: free accounts, the free trial, passes, renewals, refunds and what each side can expect.',
    lang: 'en',
    translation: '/terminos',
    prerender: true,
  },
  {
    path: '/privacidad',
    title: 'Aviso de privacidad · JobBear',
    description:
      'Qué guarda JobBear, qué partes de tus correos de trabajo lee la IA, quién más maneja tus datos y cómo exportarlos o borrarlos.',
    lang: 'es',
    translation: '/privacy',
    prerender: true,
  },
  {
    path: '/terminos',
    title: 'Términos del servicio · JobBear',
    description:
      'Los términos para usar JobBear: cuentas gratuitas, la prueba gratis, los pases, las renovaciones, los reembolsos y qué puede esperar cada parte.',
    lang: 'es',
    translation: '/terms',
    prerender: true,
  },
]

/**
 * The app's own addresses (App.tsx), as Cloudflare patterns. They all get the same empty page
 * and React Router does the rest. An address that is neither here nor above is a real 404, so
 * a new route has to be added here; pages.test.ts fails if one is missing.
 */
export const APP_PATHS: readonly string[] = [
  '/auth/verify',
  '/auth/gmail',
  '/auth/outlook',
  '/auth/google',
  '/welcome',
  '/dashboard',
  '/applications',
  '/applications/*',
  '/calendar',
  '/follow-ups',
  '/profile',
  '/resumes',
  '/report',
  '/extension',
  '/inbox',
  '/settings',
]

export const publicPage = (path: string) => PUBLIC_PAGES.find((page) => page.path === path)
