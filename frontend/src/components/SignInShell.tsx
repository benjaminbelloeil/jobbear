import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import BearMark from './BearMark'
import Icon from './Icon'

/** The page you land on when coming back from an email link or from Google. */
export default function SignInShell({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-birch px-5">
      <div className="w-full max-w-md text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-birch-50 ring-1 ring-birch-200">
          <BearMark size={40} />
        </span>
        {children}
      </div>
    </main>
  )
}

export function SigningIn() {
  return (
    <p className="mt-6 text-lg text-bark-700" role="status">
      Signing you in…
    </p>
  )
}

/** What went wrong, and the way back to /login. */
export function SignInProblem({
  title,
  body,
  action,
}: {
  title: string
  body: string
  action: string
}) {
  return (
    <div role="alert" className="mt-6">
      <h1 className="font-display text-2xl font-bold tracking-tight text-balance">{title}</h1>
      <p className="mt-2 text-bark-700">{body}</p>
      <Link to="/login" className="btn-primary mt-6">
        {action}
        <Icon name="arrowRight" size={16} />
      </Link>
    </div>
  )
}
