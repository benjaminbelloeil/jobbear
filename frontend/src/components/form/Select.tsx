import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'

import Icon, { type IconName } from '../Icon'

export interface SelectOption {
  value: string
  label: string
  /** Optional second line under the label. */
  hint?: string
  /** Optional colour dot (any CSS colour), e.g. a status hex. */
  dot?: string
}

interface SelectProps {
  options: SelectOption[]
  /** Controlled value. Leave undefined and use defaultValue for an uncontrolled select. */
  value?: string
  defaultValue?: string
  onChange?: (value: string) => void
  /** Submitted with the form through a hidden input, like a native select. */
  name?: string
  id?: string
  label: string
  /** Keep the label for screen readers only. */
  hideLabel?: boolean
  hint?: string
  /** An error for this field: drawn under it in red and announced with it. */
  error?: string
  placeholder?: string
  icon?: IconName
  /** Shown inside the menu when there are no options. */
  emptyText?: string
  /** For long lists: the field can be typed in, and the menu shows only what matches. */
  searchable?: boolean
  className?: string
}

/** Letters typed closer together than this are one word. */
const TYPING_PAUSE_MS = 700

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/**
 * Options with every typed word somewhere in them, in any order. The ones that start with what
 * was typed come first, because Enter picks the first.
 */
function filterOptions(options: SelectOption[], query: string) {
  const start = plain(query).trim()
  const words = start.split(/\s+/)
  const found = options.filter((option) => {
    const text = plain(`${option.label} ${option.hint ?? ''}`)
    return words.every((word) => text.includes(word))
  })
  const rank = (option: SelectOption) => (plain(option.label).startsWith(start) ? 0 : 1)
  return found.sort((a, b) => rank(a) - rank(b))
}

/**
 * JobBear's dropdown: a combobox (WAI-ARIA APG pattern). Focus stays on the field; arrows move
 * through the menu, Enter picks, Escape closes. Typing jumps to the first option that starts
 * with the typed letters, or, when `searchable`, narrows the menu to what matches.
 */
export default function Select({
  options: allOptions,
  value,
  defaultValue = '',
  onChange,
  name,
  id,
  label,
  hideLabel = false,
  hint,
  error,
  placeholder = 'Choose…',
  icon,
  emptyText = 'Nothing to choose yet',
  searchable = false,
  className = '',
}: SelectProps) {
  const autoId = useId()
  const buttonId = id ?? `${autoId}-button`
  const labelId = `${autoId}-label`
  const listId = `${autoId}-list`
  const optionId = (index: number) => `${autoId}-option-${index}`

  const [inner, setInner] = useState(defaultValue)
  const current = value ?? inner
  const selected = allOptions.find((option) => option.value === current)

  const [open, setOpen] = useState(false)
  // What was typed since the menu opened (searchable only).
  const [query, setQuery] = useState('')
  const options = query ? filterOptions(allOptions, query) : allOptions
  const selectedIndex = options.findIndex((option) => option.value === current)
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLUListElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const typed = useRef({ letters: '', at: 0 })

  const close = () => {
    setOpen(false)
    setQuery('')
  }
  const search = (text: string) => {
    setQuery(text)
    // Nothing typed is the whole list again, where the current choice is the one to start from.
    const chosen = allOptions.findIndex((option) => option.value === current)
    setActive(text ? 0 : Math.max(0, chosen))
    setOpen(true)
  }
  const openAt = (index: number) => {
    setActive(Math.max(0, Math.min(options.length - 1, index)))
    setOpen(true)
  }

  const choose = (index: number) => {
    const option = options[index]
    if (!option) return
    if (value === undefined) setInner(option.value)
    onChange?.(option.value)
    close()
  }

  /** Where the letters typed so far lead: one letter moves on to the next match, more refine it. */
  const jumpTo = (key: string) => {
    const now = Date.now()
    const before = now - typed.current.at < TYPING_PAUSE_MS ? typed.current.letters : ''
    typed.current = { letters: before + plain(key), at: now }
    // "ss" is S pressed twice: the second one that starts with S.
    const letters = /^(.)\1*$/u.test(typed.current.letters)
      ? typed.current.letters.slice(0, 1)
      : typed.current.letters
    const from = (open ? active : selectedIndex) + (letters.length === 1 ? 1 : 0)
    const start = Math.max(0, from)
    const ordered = [...options.slice(start), ...options.slice(0, start)]
    const hit = ordered.find((option) => plain(option.label).startsWith(letters))
    if (!hit) return
    if (open) setActive(options.indexOf(hit))
    else choose(options.indexOf(hit))
  }

  // Keep the highlighted option visible while arrowing through a long list.
  useEffect(() => {
    if (!open) return
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active, open])

  // Closed, the field shows the choice. Selected, so pasting or dictating replaces it.
  useEffect(() => {
    if (!open && inputRef.current === document.activeElement) inputRef.current?.select()
  }, [open])

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    // Enter and the arrows belong to the keyboard while it composes a character (Japanese, é).
    if (event.nativeEvent.isComposing) return
    const last = options.length - 1
    const { key } = event

    const isLetter = key.length === 1 && !event.metaKey && !event.ctrlKey

    if (searchable) {
      // Closed, the field shows the choice: typing starts a search instead of editing it.
      if (!open && ((isLetter && key !== ' ') || key === 'Backspace')) {
        event.preventDefault()
        search(key === 'Backspace' ? '' : key)
        return
      }
      // Open, these belong to the text being typed.
      if (open && ([' ', 'Home', 'End'].includes(key) || isLetter)) return
      // Leaving without having typed or moved keeps things as they were.
      if (open && key === 'Tab' && !query && active === Math.max(0, selectedIndex)) return
    } else if (isLetter && (key !== ' ' || Date.now() - typed.current.at < TYPING_PAUSE_MS)) {
      event.preventDefault()
      jumpTo(key)
      return
    }

    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) {
        event.preventDefault()
        openAt(selectedIndex >= 0 ? selectedIndex : 0)
      } else if (key === 'Home' || key === 'End') {
        event.preventDefault()
        openAt(key === 'Home' ? 0 : last)
      }
      return
    }

    switch (key) {
      case 'ArrowDown':
        event.preventDefault()
        setActive((index) => Math.min(last, index + 1))
        break
      case 'ArrowUp':
        event.preventDefault()
        if (event.altKey) choose(active)
        else setActive((index) => Math.max(0, index - 1))
        break
      case 'Home':
      case 'PageUp':
        event.preventDefault()
        setActive(0)
        break
      case 'End':
      case 'PageDown':
        event.preventDefault()
        setActive(last)
        break
      case 'Enter':
      case ' ':
        event.preventDefault()
        choose(active)
        break
      case 'Tab':
        choose(active)
        break
      case 'Escape':
        event.preventDefault()
        close()
        break
    }
  }

  const nothing = `Nothing matches “${query.trim()}”`
  const iconClass = `pointer-events-none absolute left-3.5 transition-colors ${open ? 'text-honey-800' : 'text-bark-400'}`
  const chevronClass = `pointer-events-none absolute right-3.5 text-bark-500 transition-transform duration-200 ease-arrive ${
    open ? 'rotate-180' : ''
  }`

  return (
    <div className={`relative ${className}`}>
      <span id={labelId} className={hideLabel ? 'sr-only' : 'label'}>
        {label}
      </span>
      {searchable ? (
        <span className={`relative block ${hideLabel ? '' : 'mt-1.5'}`}>
          {icon && (
            <Icon name={icon} size={17} className={`${iconClass} top-1/2 -translate-y-1/2`} />
          )}
          <input
            ref={inputRef}
            id={buttonId}
            type="text"
            role="combobox"
            autoComplete="off"
            spellCheck={false}
            aria-autocomplete="list"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls={listId}
            aria-labelledby={labelId}
            aria-activedescendant={open && options.length ? optionId(active) : undefined}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${autoId}-error` : undefined}
            value={open ? query : (selected?.label ?? '')}
            placeholder={open ? 'Type to search' : placeholder}
            onChange={(event) => search(event.target.value)}
            onClick={() => {
              if (!open) openAt(selectedIndex)
            }}
            onKeyDown={onKeyDown}
            onFocus={(event) => event.target.select()}
            onBlur={close}
            className={`field truncate pr-10 ${icon ? 'pl-10' : ''}`}
          />
          <Icon
            name="chevronDown"
            size={16}
            className={`${chevronClass} top-1/2 -translate-y-1/2`}
          />
        </span>
      ) : (
        <button
          id={buttonId}
          type="button"
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listId}
          aria-labelledby={`${labelId} ${buttonId}`}
          aria-activedescendant={open && options.length ? optionId(active) : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${autoId}-error` : undefined}
          onClick={() => (open ? setOpen(false) : openAt(selectedIndex >= 0 ? selectedIndex : 0))}
          onKeyDown={onKeyDown}
          onBlur={() => setOpen(false)}
          className={`relative field flex items-center gap-2.5 pr-10 text-left ${
            hideLabel ? '' : 'mt-1.5'
          } ${icon ? 'pl-10' : ''}`}
        >
          {icon && <Icon name={icon} size={17} className={iconClass} />}
          {selected?.dot && (
            <span
              aria-hidden
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: selected.dot }}
            />
          )}
          <span className={`min-w-0 flex-1 truncate ${selected ? '' : 'text-bark-500'}`}>
            {selected?.label ?? placeholder}
          </span>
          <Icon name="chevronDown" size={16} className={chevronClass} />
        </button>
      )}

      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-labelledby={labelId}
          tabIndex={-1}
          className="popover inset-x-0 max-h-72 overflow-y-auto overscroll-contain"
        >
          {options.length === 0 && (
            <li role="presentation" className="px-3 py-6 text-center text-sm text-bark-500">
              {query ? nothing : emptyText}
            </li>
          )}
          {options.map((option, index) => {
            const isSelected = index === selectedIndex
            return (
              <li
                key={option.value}
                id={optionId(index)}
                role="option"
                data-index={index}
                aria-selected={isSelected}
                data-active={index === active}
                // Keep focus on the button so the menu doesn't close before the click lands.
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(index)}
                className="option"
              >
                {option.dot && (
                  <span
                    aria-hidden
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: option.dot }}
                  />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{option.label}</span>
                  {option.hint && (
                    <span className="block truncate text-xs font-normal text-bark-500">
                      {option.hint}
                    </span>
                  )}
                </span>
                <Icon
                  name="check"
                  size={16}
                  className={`text-honey-800 transition-opacity ${isSelected ? 'opacity-100' : 'opacity-0'}`}
                />
              </li>
            )
          })}
        </ul>
      )}

      {searchable && (
        <span role="status" className="sr-only">
          {open && query && (options.length ? `${options.length} found` : nothing)}
        </span>
      )}
      {name && <input type="hidden" name={name} value={current} />}
      {hint && <span className="hint">{hint}</span>}
      {error && (
        <span id={`${autoId}-error`} className="field-error">
          {error}
        </span>
      )}
    </div>
  )
}
