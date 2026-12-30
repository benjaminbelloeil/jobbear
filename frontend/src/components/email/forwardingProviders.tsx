import type { ReactNode } from 'react'

import Icon from '../Icon'
import type { Provider } from './forwardingSteps'
import { MailboxMark } from './MailboxPicker'

export const PROVIDERS: { id: Provider; label: string; detail: string; mark: ReactNode }[] = [
  {
    id: 'gmail',
    label: 'Gmail',
    detail: 'Personal or Workspace',
    mark: <MailboxMark id="gmail" />,
  },
  {
    id: 'outlook',
    label: 'Outlook',
    detail: 'Hotmail, Live, Microsoft 365',
    mark: <MailboxMark id="outlook" />,
  },
  {
    id: 'other',
    label: 'Something else',
    detail: 'iCloud, Yahoo, Proton…',
    mark: <Icon name="globe" size={20} className="text-bark-500" />,
  },
]
