import { type FormEvent, useId, useRef, useState } from 'react'

import { useApplicationLinks } from '../../hooks/useApplications'
import { useAddLink, useRemoveLink } from '../../hooks/useMutations'
import { errorMessage } from '../../lib/apiErrors'
import { typedLink } from '../../lib/webLink'
import EmptyState from '../EmptyState'
import Icon from '../Icon'
import LinkList from '../LinkList'
import Panel from '../Panel'

/** Every link of an application in one place, with room for the user's own. */
export default function LinksPanel({ appId }: { appId: number }) {
  const links = useApplicationLinks(appId)
  const remove = useRemoveLink(appId)
  const [adding, setAdding] = useState(false)
  const addButton = useRef<HTMLButtonElement>(null)
  const focusAdd = () => requestAnimationFrame(() => addButton.current?.focus())
  const close = () => {
    setAdding(false)
    focusAdd()
  }

  return (
    <Panel
      title="Links"
      description="The posting, links from your emails, and your own."
      actions={
        !adding && (
          <button
            ref={addButton}
            type="button"
            onClick={() => setAdding(true)}
            className="btn-ghost"
          >
            <Icon name="plus" size={15} />
            Add link
          </button>
        )
      }
    >
      {adding && <AddLink appId={appId} onDone={close} />}
      {links.isPending ? null : links.isError ? (
        <p className="text-sm text-bark-700">Couldn’t load the links. Reload to try again.</p>
      ) : links.data.length > 0 ? (
        <LinkList
          links={links.data}
          actionFor={({ id }, name) =>
            id != null && (
              <button
                type="button"
                aria-label={`Remove ${name}`}
                title="Remove"
                disabled={remove.isPending}
                onClick={() => remove.mutate(id, { onSuccess: focusAdd })}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-control text-bark-500 transition-colors hover:bg-berry-50 hover:text-berry disabled:opacity-50"
              >
                <Icon name="x" size={16} />
              </button>
            )
          }
        />
      ) : (
        !adding && (
          <EmptyState compact title="No links yet">
            Add one, or wait for an email: assessments and booking pages appear here.
          </EmptyState>
        )
      )}
      {remove.isError && (
        <p role="alert" className="mt-3 text-sm font-medium text-berry">
          {errorMessage(remove.error, 'The link wasn’t removed. Try again.')}
        </p>
      )}
    </Panel>
  )
}

function AddLink({ appId, onDone }: { appId: number; onDone: () => void }) {
  const add = useAddLink(appId)
  const id = useId()
  const [url, setUrl] = useState('')
  const [label, setLabel] = useState('')
  const [invalid, setInvalid] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (add.isPending) return
    const link = typedLink(url)
    setInvalid(!link)
    if (link) add.mutate({ url: link, label: label.trim() || null }, { onSuccess: onDone })
    else input.current?.focus()
  }
  const error = invalid
    ? 'That isn’t a web address. Paste the full link.'
    : add.error
      ? errorMessage(add.error, 'The link wasn’t saved. Try again.')
      : ''

  return (
    <form noValidate onSubmit={save} className="mb-5 border-b border-birch-200 pb-5">
      <label htmlFor={`${id}-url`} className="label">
        Link
      </label>
      <input
        ref={input}
        id={`${id}-url`}
        type="url"
        autoFocus
        maxLength={1000}
        value={url}
        onChange={(event) => {
          setUrl(event.target.value)
          setInvalid(false)
        }}
        aria-invalid={invalid || undefined}
        aria-describedby={`${id}-error`}
        placeholder="https://"
        className="mt-1.5 field"
      />
      <label htmlFor={`${id}-label`} className="mt-3 block label">
        Name <span className="font-normal text-bark-500">(optional)</span>
      </label>
      <input
        id={`${id}-label`}
        maxLength={120}
        value={label}
        onChange={(event) => setLabel(event.target.value)}
        placeholder="Take-home test"
        className="mt-1.5 field"
      />
      <p
        id={`${id}-error`}
        role="alert"
        className="mt-2 text-sm font-medium text-berry empty:hidden"
      >
        {error}
      </p>
      <div className="mt-3 flex gap-2">
        <button type="submit" disabled={add.isPending} className="btn-primary">
          {add.isPending ? 'Saving…' : 'Save link'}
        </button>
        <button type="button" onClick={onDone} className="btn-ghost">
          Cancel
        </button>
      </div>
    </form>
  )
}
