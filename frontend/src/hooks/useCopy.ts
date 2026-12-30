import { useState } from 'react'

/** Copy text, then say so for two seconds. `copied` is the id of what was just copied. */
export function useCopy() {
  const [copied, setCopied] = useState<string | null>(null)
  const copy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(id)
      window.setTimeout(() => setCopied((current) => (current === id ? null : current)), 2000)
      return true
    } catch {
      setCopied(null)
      return false
    }
  }
  return { copied, copy }
}
