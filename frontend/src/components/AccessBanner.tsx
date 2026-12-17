import { Link, useLocation } from 'react-router-dom'

import { useBilling } from '../hooks/useBilling'
import { accessNotice } from '../lib/passes'
import Icon from './Icon'

/**
 * A line above every page when hosted access is ending or has ended (6.8f).
 *
 * Ended: the account is read-only (adding and syncing answer 402), so say so plainly and
 * say the data is safe. Ending soon: a quiet reminder from three days out. Nothing on a
 * self-hosted server (state "unlimited"), and nothing on the Billing tab, which already
 * says all of this.
 */
export default function AccessBanner() {
  const { data } = useBilling()
  const location = useLocation()
  const notice = accessNotice(data)
  const onBillingTab =
    location.pathname.startsWith('/settings') &&
    new URLSearchParams(location.search).get('tab') === 'billing'
  if (!notice || onBillingTab || !data) return null

  const wasTrial = data.pass_ends_at === null
  const ended = notice.tone === 'ended'
  const message = ended
    ? `Your ${wasTrial ? 'free trial' : 'pass'} has ended. Everything you tracked is still here to read; buy a pass to add applications and sync email again.`
    : `Your ${wasTrial ? 'free trial' : 'pass'} ends ${
        notice.days === 0 ? 'today' : `in ${notice.days} day${notice.days === 1 ? '' : 's'}`
      }. Passes are one-time payments and stop on their own.`

  return (
    <div
      role="status"
      className={`mb-6 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-control px-4 py-3 text-sm ${
        ended
          ? 'text-birch-100 bg-bark'
          : 'bg-honey-50 text-bark-700 ring-1 ring-honey/40 ring-inset'
      }`}
    >
      <Icon
        name={ended ? 'lock' : 'hourglass'}
        size={18}
        className={`shrink-0 ${ended ? 'text-honey' : 'text-honey-800'}`}
      />
      <p className="min-w-0 flex-1 basis-64">{message}</p>
      <Link to="/settings?tab=billing" className={ended ? 'btn-honey' : 'btn-soft'}>
        {ended ? 'Buy a pass' : 'See passes'}
      </Link>
    </div>
  )
}
