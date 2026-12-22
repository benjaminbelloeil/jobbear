import { useEffect, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { LEGAL } from '../../pages/legal/legal'
import BearMark from '../BearMark'
import Icon from '../Icon'
import { NAV_LINKS, REPO_URL } from '../landing/siteLinks'
import SiteFooter from '../landing/SiteFooter'

export interface LegalSection {
  id: string
  title: string
  body: ReactNode
}

const COPY = {
  en: {
    pages: [
      { to: '/privacy', label: 'Privacy' },
      { to: '/terms', label: 'Terms' },
    ],
    pagesLabel: 'Legal pages',
    contents: 'On this page',
    updated: `Last updated ${LEGAL.updated}`,
    draft: 'This is a draft and isn’t in force yet. Highlighted parts still have to be filled in.',
  },
  es: {
    pages: [
      { to: '/privacidad', label: 'Privacidad' },
      { to: '/terminos', label: 'Términos' },
    ],
    pagesLabel: 'Páginas legales',
    contents: 'En esta página',
    updated: `Última actualización: ${LEGAL.updatedEs}`,
    draft: 'Esto es un borrador y aún no está en vigor. Falta completar las partes resaltadas.',
  },
}

/** Each page and the same page in the other language. */
const OTHER_LANGUAGE: Record<string, string> = {
  '/privacy': '/privacidad',
  '/terms': '/terminos',
  '/privacidad': '/privacy',
  '/terminos': '/terms',
}

/**
 * The layout shared by the privacy policy and the terms: a short answer first, then the full
 * text. In English and Spanish, because a contract made in Mexico has to be in Spanish.
 */
export default function LegalPage({
  lang = 'en',
  title,
  summary,
  sections,
}: {
  lang?: 'en' | 'es'
  title: string
  /** The whole document in a few plain sentences. */
  summary: ReactNode
  sections: LegalSection[]
}) {
  const { pathname, hash } = useLocation()
  const copy = COPY[lang]

  useEffect(() => {
    document.title = `${title} · JobBear`
    return () => {
      document.title = 'JobBear'
    }
  }, [title])

  // A single-page app keeps the old scroll position and doesn't jump to a #section itself.
  useEffect(() => {
    const target = hash ? document.getElementById(hash.slice(1)) : null
    if (target) target.scrollIntoView({ block: 'start', behavior: 'instant' })
    else window.scrollTo({ top: 0, behavior: 'instant' })
  }, [pathname, hash])

  return (
    <div className="bg-birch">
      <div lang={lang} className="bg-bark text-birch-50">
        <header className="mx-auto flex max-w-360 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-4 sm:px-8 lg:px-12">
          <Link
            to="/"
            className="inline-flex items-center gap-2.5 rounded-control font-display text-xl font-bold"
          >
            <span className="grid h-10 w-10 place-items-center rounded-full bg-birch">
              <BearMark size={28} />
            </span>
            JobBear
          </Link>
          <nav aria-label={copy.pagesLabel} className="flex items-center gap-1 max-sm:-ml-3">
            {copy.pages.map(({ to, label }) => (
              <Link
                key={to}
                to={to}
                aria-current={pathname === to ? 'page' : undefined}
                className="rounded-control px-3 py-2.5 text-sm font-medium text-birch-300 hover:text-birch-50 aria-[current=page]:bg-birch/10 aria-[current=page]:text-birch-50"
              >
                {label}
              </Link>
            ))}
            <Link
              to={OTHER_LANGUAGE[pathname] ?? '/privacy'}
              lang={lang === 'en' ? 'es' : 'en'}
              hrefLang={lang === 'en' ? 'es' : 'en'}
              className="rounded-control px-3 py-2.5 text-sm font-medium text-birch-300 underline underline-offset-4 hover:text-birch-50"
            >
              {lang === 'en' ? 'Español' : 'English'}
            </Link>
          </nav>
        </header>
        <div className="mx-auto max-w-360 px-5 pt-10 pb-14 sm:px-8 sm:pt-16 sm:pb-20 lg:px-12">
          <h1 className="text-4xl leading-[1.04] font-extrabold tracking-[-0.03em] text-balance sm:text-6xl">
            {title}
          </h1>
          <div className="mt-6 max-w-[65ch] space-y-4 text-lg leading-relaxed text-pretty text-birch-300">
            {summary}
          </div>
          <p className="mt-6 text-sm text-birch-300">{copy.updated}</p>
        </div>
      </div>

      <div
        lang={lang}
        className="mx-auto grid max-w-360 gap-10 px-5 py-12 sm:px-8 sm:py-16 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-16 lg:px-12"
      >
        <nav aria-label={copy.contents} className="lg:sticky lg:top-8 lg:self-start">
          <h2 className="text-sm font-bold">{copy.contents}</h2>
          <ul className="mt-3 grid gap-x-6 sm:grid-cols-2 lg:grid-cols-1">
            {sections.map(({ id, title: label }) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  className="block py-1.5 text-sm text-bark-700 underline-offset-4 hover:text-bark hover:underline"
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <main id="main" className="min-w-0">
          {LEGAL.draft && (
            <p
              role="note"
              className="mb-10 flex max-w-[70ch] items-start gap-3 rounded-panel bg-honey/20 p-4 text-sm leading-relaxed"
            >
              <Icon name="alert" size={18} className="mt-0.5 shrink-0" />
              {copy.draft}
            </p>
          )}
          <div className="space-y-12">
            {sections.map((section) => (
              <section key={section.id} id={section.id} className="scroll-mt-8">
                <h2 className="text-2xl font-bold tracking-tight">{section.title}</h2>
                <div className="mt-4 max-w-[70ch] space-y-4 leading-relaxed text-pretty text-bark-700 [&_a]:font-semibold [&_a]:text-bark [&_a]:underline [&_a]:underline-offset-4 [&_strong]:font-semibold [&_strong]:text-bark [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">
                  {section.body}
                </div>
              </section>
            ))}
          </div>
        </main>
      </div>

      <SiteFooter links={NAV_LINKS} repoUrl={REPO_URL} away />
    </div>
  )
}
