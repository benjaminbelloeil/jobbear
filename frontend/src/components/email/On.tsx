import type { ReactNode } from 'react'

/** The words on a button or menu in the other app. */
export default function On({ children }: { children: ReactNode }) {
  return <b className="font-semibold text-bark">{children}</b>
}
