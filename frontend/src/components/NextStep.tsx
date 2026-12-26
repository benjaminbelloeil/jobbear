import { NEEDS_YOU } from '../lib/statusRules'
import type { NextAction } from '../types'
import Icon from './Icon'
import { NEXT_ACTION_LABELS } from './statusStyles'

/** An application's next step. Yours stand out in honey; waiting for the company is plain. */
export default function NextStep({ action }: { action: NextAction }) {
  if (!NEEDS_YOU.includes(action)) return NEXT_ACTION_LABELS[action]
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-honey-50 px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap text-honey-800 ring-1 ring-honey/50 ring-inset">
      {action === 'FINISH_APPLICATION' && <Icon name="pencil" size={12} />}
      {NEXT_ACTION_LABELS[action]}
    </span>
  )
}
