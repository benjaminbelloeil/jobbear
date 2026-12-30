import type { ReactNode } from 'react'

/** The red box at the end of a page, for the one thing there that can't be undone. */
export default function DangerBox({ children }: { children: ReactNode }) {
  return (
    <section className="rounded-panel border border-ember/25 bg-ember-50 p-5 sm:p-6">
      {children}
    </section>
  )
}
