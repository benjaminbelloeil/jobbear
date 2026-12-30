import { Link } from 'react-router-dom'

import BearMark from '../BearMark'
import { useLandingCopy } from './copy/context'
import type { NavLink } from './SiteHeader'

/**
 * Footer of the public pages: the brand, the landing page's sections, and the project's own
 * documents. `away`: shown on another page, so the section links lead back to the landing page.
 */
export default function SiteFooter({
  links,
  repoUrl,
  away = false,
}: {
  links: NavLink[]
  repoUrl: string
  away?: boolean
}) {
  const { footer, signIn, home, otherLanguage } = useLandingCopy()
  const project: [label: string, href: string][] = [
    [footer.source, repoUrl],
    [footer.license, `${repoUrl}/blob/main/LICENSE`],
    [footer.contributing, `${repoUrl}/blob/main/CONTRIBUTING.md`],
    [footer.security, `${repoUrl}/blob/main/.github/SECURITY.md`],
    // Routed by Cloudflare Email Routing to the maintainer's inbox (6.10c).
    [footer.contact, 'mailto:support@jobbear.org'],
  ]

  return (
    <footer className="bg-bark text-birch-300">
      <div className="mx-auto grid max-w-360 gap-12 px-5 py-16 sm:px-8 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)] lg:px-12">
        <div>
          <Link
            to={home}
            className="inline-flex items-center gap-2.5 rounded-control font-display text-2xl font-bold text-birch-50"
          >
            <span className="grid h-11 w-11 place-items-center rounded-full bg-birch">
              <BearMark size={32} />
            </span>
            JobBear
          </Link>
          <p className="mt-4 max-w-sm leading-relaxed">{footer.about}</p>
        </div>

        <nav aria-label={away ? footer.homePage : footer.pageSections}>
          <h2 className="font-display text-sm font-bold text-birch-50">
            {away ? footer.homePage : footer.onThisPage}
          </h2>
          <ul className="mt-4 space-y-3">
            {links.map(({ id, label }) => (
              <li key={id}>
                <a href={`${away ? '/' : ''}#${id}`} className="hover:text-birch-50">
                  {label}
                </a>
              </li>
            ))}
            <li>
              <Link to="/email-job-tracker" className="hover:text-birch-50">
                {footer.emailReading}
              </Link>
            </li>
            <li>
              <Link to="/login" className="hover:text-birch-50">
                {signIn}
              </Link>
            </li>
          </ul>
        </nav>

        <nav aria-label={footer.project}>
          <h2 className="font-display text-sm font-bold text-birch-50">{footer.project}</h2>
          <ul className="mt-4 space-y-3">
            {project.map(([label, href]) => (
              <li key={label}>
                <a href={href} className="hover:text-birch-50">
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <div className="border-t border-birch/10">
        <div className="mx-auto flex max-w-360 flex-wrap items-center gap-x-3 gap-y-1 px-5 py-6 text-sm sm:px-8 lg:px-12">
          <BearMark size={24} mood="asleep" />
          <p>{footer.freeToSelfHost}</p>
          <ul className="ml-auto flex gap-5">
            {!away && (
              <li>
                <Link
                  to={otherLanguage.path}
                  lang={otherLanguage.lang}
                  hrefLang={otherLanguage.lang}
                  className="inline-block py-2 hover:text-birch-50"
                >
                  {otherLanguage.label}
                </Link>
              </li>
            )}
            <li>
              <Link to={footer.privacy.path} className="inline-block py-2 hover:text-birch-50">
                {footer.privacy.label}
              </Link>
            </li>
            <li>
              <Link to={footer.terms.path} className="inline-block py-2 hover:text-birch-50">
                {footer.terms.label}
              </Link>
            </li>
          </ul>
        </div>
      </div>
    </footer>
  )
}
