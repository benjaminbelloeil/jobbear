import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { useDeleteApplication } from '../../hooks/useMutations'
import { errorMessage } from '../../lib/apiErrors'
import type { Application } from '../../types'

/** Delete the application, after asking. At the end of the page, away from everyday actions. */
export default function DeleteApplication({ app }: { app: Application }) {
  const remove = useDeleteApplication(app.id)
  const navigate = useNavigate()
  const [confirming, setConfirming] = useState(false)
  const deleteButton = useRef<HTMLButtonElement>(null)
  const question = useRef<HTMLDivElement>(null)

  const ask = () => {
    setConfirming(true)
    // The question is taller than the button, and this is the end of the page: without this its
    // answers open behind the phone's bottom bar.
    requestAnimationFrame(() => question.current?.scrollIntoView({ block: 'nearest' }))
  }
  const keep = () => {
    setConfirming(false)
    remove.reset()
    // The button comes back on the next frame; keyboard users continue from it.
    requestAnimationFrame(() => deleteButton.current?.focus())
  }

  if (!confirming) {
    return (
      <button
        ref={deleteButton}
        type="button"
        onClick={ask}
        className="btn-ghost -ml-3 text-berry hover:bg-berry-50 hover:text-berry"
      >
        Delete application
      </button>
    )
  }
  return (
    <div
      ref={question}
      className="scroll-mb-32 lg:scroll-mb-8"
      role="group"
      aria-labelledby="delete-question"
      aria-describedby="delete-consequences"
    >
      <p id="delete-question" className="font-semibold wrap-break-word">
        Delete {app.position}
        {app.company && ` at ${app.company.name}`}?
      </p>
      <p
        id="delete-consequences"
        className="mt-1 max-w-[65ch] text-sm leading-relaxed text-bark-700"
      >
        Its notes, links, saved posting and history go too, and your stats stop counting it. This
        can’t be undone.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            if (remove.isPending) return
            // Replace: Back should not return to a page that is gone.
            remove.mutate(undefined, {
              onSuccess: () => void navigate('/applications', { replace: true }),
            })
          }}
          aria-busy={remove.isPending || undefined}
          className="btn-soft text-berry hover:bg-berry-50 hover:text-berry"
        >
          {remove.isPending ? 'Deleting…' : 'Yes, delete it'}
        </button>
        {/* The safe answer has the focus, so pressing Enter twice deletes nothing. */}
        <button
          type="button"
          autoFocus
          onClick={() => {
            if (!remove.isPending) keep()
          }}
          className="btn-ghost"
        >
          Keep it
        </button>
      </div>
      <p role="alert" className="mt-2 text-sm font-medium text-berry empty:hidden">
        {remove.error ? errorMessage(remove.error, 'It wasn’t deleted. Try again.') : ''}
      </p>
    </div>
  )
}
