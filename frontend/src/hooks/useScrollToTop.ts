import { useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

/**
 * Open every page at the top: a single-page app keeps the last page's scroll position. Back and
 * Forward ("POP") are left to the browser, which returns to where you were, and a change of
 * filters or tab is still the same page.
 */
export function useScrollToTop() {
  const { pathname, hash } = useLocation()
  const navigation = useNavigationType()
  const lastPath = useRef(pathname)
  // Before the new page is painted, so it never shows halfway down first.
  useLayoutEffect(() => {
    if (lastPath.current === pathname) return
    lastPath.current = pathname
    // "instant": the site scrolls smoothly by default, which would glide up the new page.
    if (navigation !== 'POP' && !hash) window.scrollTo({ top: 0, behavior: 'instant' })
  }, [pathname, hash, navigation])
}
