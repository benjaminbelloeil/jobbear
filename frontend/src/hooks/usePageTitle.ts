import { useEffect } from 'react'

/** Sets the browser tab's title while the page is open. */
export function usePageTitle(title: string) {
  useEffect(() => {
    document.title = title
    return () => {
      document.title = 'JobBear'
    }
  }, [title])
}
