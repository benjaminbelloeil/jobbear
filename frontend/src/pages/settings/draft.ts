import { createContext, type Dispatch, type SetStateAction, useContext } from 'react'

import type { Preferences } from '../../types'

/** The settings the Save button beside the tabs saves. Everything else saves on its own. */
export type Draftable = Pick<
  Preferences,
  'weekly_goal' | 'follow_up_after_days' | 'ghosted_after_days' | 'auto_update_above'
>

interface SettingsDraft {
  /** Edited but not saved yet. Kept while you move between tabs, so one save covers all. */
  draft: Partial<Draftable>
  change: (values: Partial<Draftable>) => void
  /** A field holds something that can't be saved (an empty goal): Save waits. */
  setInvalid: (invalid: boolean) => void
}

export const SettingsDraftContext = createContext<SettingsDraft | null>(null)

type NameDraft = [string | undefined, Dispatch<SetStateAction<string | undefined>>]

/** The name typed in the Account tab. Kept between tabs too, but its own button saves it. */
export const NameDraftContext = createContext<NameDraft | null>(null)

export function useNameDraft(): NameDraft {
  const context = useContext(NameDraftContext)
  if (!context) throw new Error('useNameDraft needs the Settings page around it')
  return context
}

/** The saved preferences with your unsaved edits on top, and how to edit them. */
export function useSettingsDraft(saved: Preferences) {
  const context = useContext(SettingsDraftContext)
  if (!context) throw new Error('useSettingsDraft needs the Settings page around it')
  return { ...context, values: { ...saved, ...context.draft } }
}

/** Only the edits that differ from what's saved: moving a slider back leaves nothing to save. */
export function pendingChanges(
  draft: Partial<Draftable>,
  saved: Preferences | undefined,
): Partial<Draftable> {
  if (!saved) return {}
  return Object.fromEntries(
    Object.entries(draft).filter(([key, value]) => saved[key as keyof Draftable] !== value),
  )
}
