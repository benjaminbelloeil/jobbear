import { useCallback, useEffect, useState } from 'react'

const KEY = 'jobbear.sidebar-collapsed'

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target.isContentEditable ||
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT'
  )
}

/**
 * Whether the desktop sidebar is folded to its icon rail. Remembered per browser, and
 * toggled with the "[" key (the same key Linear and Notion use) when not typing.
 */
export default function useSidebarCollapsed(): [boolean, () => void] {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(KEY) === '1'
    } catch {
      return false
    }
  })

  const toggle = useCallback(() => {
    setCollapsed((was) => {
      try {
        localStorage.setItem(KEY, was ? '0' : '1')
      } catch {
        // Storage blocked (private window): it still folds, it just won't remember.
      }
      return !was
    })
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '[' || event.metaKey || event.ctrlKey || event.altKey) return
      if (isTyping(event.target)) return
      event.preventDefault()
      toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggle])

  return [collapsed, toggle]
}
