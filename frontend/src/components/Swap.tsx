import { type ReactNode, useEffect, useRef } from 'react'

/**
 * A button that turns into its question, and back: one folds away while the other unfolds, so the
 * page glides instead of jumping. Both stay on the page; the folded one can't be seen, focused or
 * read out. The question's `data-first` control gets the focus.
 */
export default function Swap({
  open,
  button,
  children,
}: {
  open: boolean
  button: ReactNode
  children: ReactNode
}) {
  const closed = useRef<HTMLDivElement>(null)
  const question = useRef<HTMLDivElement>(null)
  const wasOpen = useRef(open)

  useEffect(() => {
    if (wasOpen.current === open) return
    wasOpen.current = open
    const next = open
      ? question.current?.querySelector<HTMLElement>('[data-first]')
      : closed.current?.querySelector<HTMLElement>('button')
    // Scrolling waits until it has its full height, below.
    next?.focus({ preventScroll: true })
  }, [open])

  return (
    <div>
      <div ref={closed} className="swap-pane" data-open={!open} aria-hidden={open} inert={open}>
        <div>{button}</div>
      </div>
      <div
        ref={question}
        className="swap-pane scroll-mb-32 lg:scroll-mb-8"
        data-open={open}
        aria-hidden={!open}
        inert={!open}
        onTransitionEnd={(event) => {
          // It is taller than the button and often at the end of the page, where its answers would
          // open behind the phone's bottom bar.
          if (open && event.target === event.currentTarget && event.propertyName !== 'opacity') {
            event.currentTarget.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
          }
        }}
      >
        <div>{children}</div>
      </div>
    </div>
  )
}
