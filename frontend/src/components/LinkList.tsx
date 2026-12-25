import type { ReactNode } from 'react'

import { isWebLink, linkHost } from '../lib/webLink'
import type { ApplicationLink } from '../types'
import Icon, { type IconName } from './Icon'

const KIND: Record<ApplicationLink['kind'], { icon: IconName; label: string }> = {
  APPLICATION: { icon: 'pencil', label: 'Your application' },
  ASSESSMENT: { icon: 'code', label: 'Online assessment' },
  SCHEDULING: { icon: 'calendar', label: 'Booking or meeting link' },
  POSTING: { icon: 'briefcase', label: 'Job posting' },
  OTHER: { icon: 'link', label: 'Link from the invite' },
  ADDED: { icon: 'link', label: 'Your link' },
}

const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })

/** What to call a link: its own name when it has one that can be trusted to describe it. */
const nameOf = ({ kind, text }: ApplicationLink) =>
  ((kind === 'OTHER' || kind === 'ADDED') && text) || KIND[kind].label

interface LinkListProps {
  links: ApplicationLink[]
  /** What goes after a link, such as the button that removes it. */
  actionFor?: (link: ApplicationLink, name: string) => ReactNode
}

/** An application's links: its posting, the user's own, and the ones from recruiter emails. */
export default function LinkList({ links, actionFor }: LinkListProps) {
  return (
    <ul className="-mx-2 space-y-1">
      {links
        .filter((link) => isWebLink(link.url))
        .map((link) => (
          <li key={link.id ?? link.url} className="flex items-center gap-1">
            <a
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex min-w-0 flex-1 items-center gap-3 rounded-control px-2 py-2.5 transition-colors duration-150 hover:bg-white"
            >
              <span className="icon-tile">
                <Icon name={KIND[link.kind].icon} size={17} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium wrap-break-word">{nameOf(link)}</span>
                <span className="block truncate text-sm text-bark-500">
                  {linkHost(link.url)}
                  {link.found_at && `, ${shortDate.format(new Date(link.found_at))}`}
                </span>
              </span>
              <Icon
                name="external"
                size={15}
                className="text-bark-500 transition-colors group-hover:text-bark"
              />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
            {actionFor?.(link, nameOf(link))}
          </li>
        ))}
    </ul>
  )
}
