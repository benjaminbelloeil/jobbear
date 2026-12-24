import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

/** On arrival, go to the #section in the address, or the top: a single-page app does neither. */
export function useScrollToHash() {
  const { pathname, hash } = useLocation()
  useEffect(() => {
    const target = hash ? document.getElementById(hash.slice(1)) : null
    if (target) target.scrollIntoView({ block: 'start', behavior: 'instant' })
    else window.scrollTo({ top: 0, behavior: 'instant' })
  }, [pathname, hash])
}
