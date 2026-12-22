import { type KeyboardEvent, type ReactNode, useId, useRef, useState } from 'react'

import Icon from '../Icon'

interface ChipInputProps {
  label: string
  values: string[]
  onChange: (values: string[]) => void
  /** Turn what was typed or pasted into entries (split, trim). */
  parse: (text: string) => string[]
  /** Why an entry can't be added, or null when it can. */
  problem?: (value: string) => string | null
  placeholder: string
  hint?: ReactNode
}

/** A list edited as chips: type and press Enter or comma to add, × to remove. */
export default function ChipInput({
  label,
  values,
  onChange,
  parse,
  problem,
  placeholder,
  hint,
}: ChipInputProps) {
  const id = useId()
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)

  const add = () => {
    const entries = parse(text)
    const wrong = entries.map((entry) => problem?.(entry)).find(Boolean)
    if (wrong) {
      setError(wrong)
      return
    }
    const have = new Set(values.map((value) => value.toLowerCase()))
    const fresh = entries.filter((entry) => !have.has(entry.toLowerCase()))
    if (fresh.length) onChange([...values, ...fresh])
    setText('')
    setError(null)
  }
  const remove = (value: string) => {
    onChange(values.filter((other) => other !== value))
    input.current?.focus() // the chip that held focus is gone
  }
  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault()
      add()
    }
  }

  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      {values.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2">
          {values.map((value) => (
            <li
              key={value}
              className="inline-flex max-w-full items-center rounded-full bg-birch-200/70 py-0.5 pr-0.5 pl-3 text-sm text-bark"
            >
              <span className="truncate">{value}</span>
              <button
                type="button"
                aria-label={`Remove ${value}`}
                onClick={() => remove(value)}
                className="ml-1 grid h-7 w-7 shrink-0 place-items-center rounded-full text-bark-500 transition-colors hover:bg-birch-300 hover:text-bark"
              >
                <Icon name="x" size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 flex gap-2">
        <input
          ref={input}
          id={id}
          value={text}
          placeholder={placeholder}
          onChange={(event) => {
            setText(event.target.value)
            setError(null)
          }}
          onKeyDown={onKey}
          aria-invalid={error !== null}
          aria-describedby={`${id}-hint`}
          className="field min-w-0 flex-1"
        />
        <button type="button" className="btn-soft" onClick={add} aria-disabled={!text.trim()}>
          <Icon name="plus" size={15} />
          Add
        </button>
      </div>
      <div id={`${id}-hint`}>
        {error ? (
          <p role="alert" className="field-error">
            {error}
          </p>
        ) : (
          hint && <p className="hint">{hint}</p>
        )}
      </div>
    </div>
  )
}
