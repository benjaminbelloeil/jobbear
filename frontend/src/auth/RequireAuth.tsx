import { Navigate, Outlet, useLocation } from 'react-router-dom'

import { isDemo } from '../mode'
import useToken from './useToken'

/** Where the guard came from, so Login can send the user back there afterwards. */
export interface LoginRedirectState {
  from?: { pathname: string; search?: string; hash?: string }
}

/**
 * Route guard for every app page (the routes inside <Layout />).
 *
 * - Demo build: always lets you in (the demo has no login).
 * - No token: redirects to /login, remembering the page you wanted in `state.from`.
 *   `replace` so Back doesn't bounce you between the page and /login.
 * - Token: renders the page.
 *
 * Because useToken() re-renders when the token is cleared, this also handles expiry: a 401
 * from any request clears the token and this component redirects on the spot.
 */
export default function RequireAuth() {
  const token = useToken()
  const location = useLocation()

  if (isDemo() || token) return <Outlet />

  const state: LoginRedirectState = {
    from: { pathname: location.pathname, search: location.search, hash: location.hash },
  }
  return <Navigate to="/login" replace state={state} />
}
