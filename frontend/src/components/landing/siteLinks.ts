import type { NavLink } from './SiteHeader'

export const REPO_URL = 'https://github.com/benjaminbelloeil/jobbear'

/** The landing page's sections, for its header and for the footer on every public page. */
export const NAV_LINKS: NavLink[] = [
  { id: 'compare', label: 'Compare' },
  { id: 'how', label: 'How it works' },
  { id: 'why', label: 'Why JobBear' },
  { id: 'your-ai', label: 'Your AI' },
  { id: 'pricing', label: 'Pricing' },
]
