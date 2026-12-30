import { type FormEvent, useEffect, useId, useState } from 'react'
import { useLocation } from 'react-router-dom'

import BearCharacter from '../../components/BearCharacter'
import PassOptions from '../../components/billing/PassOptions'
import DangerBox from '../../components/DangerBox'
import DangerButton, { Bin } from '../../components/DangerButton'
import Swap from '../../components/Swap'
import Icon from '../../components/Icon'
import Panel from '../../components/Panel'
import ErrorPanel from '../../components/states/ErrorPanel'
import { SettingsTabSkeleton } from '../../components/states/skeletons'
import {
  useAccount,
  useDeleteAccount,
  useExportData,
  useUpdateAccount,
} from '../../hooks/useAccount'
import { useBilling } from '../../hooks/useBilling'
import { useStatsSummary } from '../../hooks/useStats'
import { isDemo } from '../../mode'
import type { Account } from '../../types'
import { useNameDraft } from './draft'

const DAY_MS = 24 * 60 * 60 * 1000
const longDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' })
const percent = (rate: number) => `${Math.round(rate * 100)}%`

/** "Alex Kim" → "AK"; with no name yet, the email's first letter. */
function initials(account: Account) {
  const words = (account.name ?? account.email).split(' ').filter(Boolean)
  return words
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join('')
}

/** Settings → Account: who you are, your search in four numbers, and your data. */
export default function AccountSettings() {
  const account = useAccount()
  const { hash } = useLocation()
  const loaded = account.isSuccess
  // The Privacy tab links straight to the export and delete panels (#data). They exist
  // only once the account has loaded, so the browser's own jump would find nothing.
  useEffect(() => {
    if (loaded && hash === '#data') document.getElementById('data')?.scrollIntoView?.()
  }, [loaded, hash])
  if (account.isPending) return <SettingsTabSkeleton tab="account" />
  if (account.isError)
    return (
      <ErrorPanel
        error={account.error}
        what="your account"
        onRetry={() => void account.refetch()}
      />
    )

  return (
    <div className="space-y-6">
      <AtAGlance account={account.data} />
      <NoPassYet />
      <div className="grid gap-6 lg:grid-cols-2">
        <NamePanel account={account.data} />
        <div id="data" className="scroll-mt-32 lg:scroll-mt-20">
          <ExportPanel />
        </div>
      </div>
      <DeletePanel email={account.data.email} />
    </div>
  )
}

/** The passes on sale, while the account is on its trial or the free plan. */
function NoPassYet() {
  const { data } = useBilling()
  const withoutPass = data?.state === 'trial' || data?.state === 'free'
  // With automatic renewal on, a pass already follows the trial: nothing to offer.
  if (!data?.can_buy || !withoutPass || data.renewal?.state === 'on') return null
  return <PassOptions billing={data} />
}

function AtAGlance({ account }: { account: Account }) {
  const summary = useStatsSummary()
  const [now] = useState(() => Date.now())
  const joined = new Date(account.created_at)
  const days = Math.max(1, Math.ceil((now - joined.getTime()) / DAY_MS))
  const stats = [
    { label: 'Applications', value: summary.data?.total },
    { label: 'Response rate', value: summary.data && percent(summary.data.response_rate) },
    { label: 'Reached interview', value: summary.data && percent(summary.data.interview_rate) },
    { label: 'Days with JobBear', value: days },
  ]
  return (
    <section
      aria-label="Your search at a glance"
      className="relative overflow-hidden rounded-panel bg-bark text-birch-50"
    >
      <BearCharacter
        mood="reading"
        size={120}
        outlined
        className="pointer-events-none absolute right-4 -bottom-3 hidden md:block"
      />
      <div className="relative flex flex-wrap items-center gap-5 p-6 sm:p-8 md:pr-40">
        <span
          aria-hidden
          className="grid h-20 w-20 shrink-0 place-items-center rounded-full bg-honey font-display text-3xl font-extrabold text-bark ring-4 ring-birch/10"
        >
          {initials(account)}
        </span>
        <div className="min-w-0 flex-1 basis-52">
          <p className="font-display text-2xl font-bold tracking-tight break-words sm:text-4xl">
            {account.name ?? account.email}
          </p>
          <p className="mt-1 text-birch-300">With JobBear since {longDate.format(joined)}</p>
        </div>
      </div>
      <dl className="relative grid grid-cols-2 border-t border-birch/10 sm:grid-cols-4 md:mr-40">
        {stats.map((stat, i) => (
          <div
            key={stat.label}
            className={`px-6 py-4 sm:px-8 ${i % 2 === 1 ? 'border-l border-birch/10' : ''} ${
              i >= 2 ? 'border-t border-birch/10 sm:border-t-0' : ''
            } ${i === 2 ? 'sm:border-l' : ''}`}
          >
            <dt className="text-xs text-birch-300">{stat.label}</dt>
            <dd className="mt-1 font-display text-2xl font-bold text-honey tabular-nums">
              {stat.value ?? '–'}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function NamePanel({ account }: { account: Account }) {
  const update = useUpdateAccount()
  const [draft, setDraft] = useNameDraft()
  const name = draft ?? account.name ?? ''
  const changed = name.trim() !== (account.name ?? '')

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (changed && !update.isPending) update.mutate(name.trim() || null)
  }

  return (
    <Panel title="Account" icon="user">
      <form onSubmit={save} className="space-y-5">
        <label className="block">
          <span className="label">Name</span>
          <input
            value={name}
            maxLength={100}
            autoComplete="name"
            onChange={(event) => setDraft(event.target.value)}
            className="mt-1.5 field"
          />
        </label>
        <div>
          <p className="label">Email</p>
          <p className="mt-1.5 flex items-center gap-2 text-sm break-all text-bark-700">
            <Icon name="mail" size={16} className="shrink-0 text-bark-500" />
            {account.email}
          </p>
          <p className="hint">
            Your sign-in links go here. There’s no password to remember or to lose.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <button type="submit" className="btn-honey" aria-disabled={!changed || update.isPending}>
            {update.isPending ? 'Saving…' : 'Save name'}
          </button>
          <p role="status" className="text-sm text-pine-700">
            {update.isSuccess && !changed ? 'Saved.' : ''}
          </p>
        </div>
        {update.isError && (
          <p role="alert" className="text-sm text-berry">
            Your name wasn’t saved. Try again in a moment.
          </p>
        )}
      </form>
    </Panel>
  )
}

function ExportPanel() {
  const download = useExportData()
  return (
    <Panel title="Export your data" icon="download" className="flex h-full flex-col">
      <p className="text-sm leading-relaxed text-bark-700">
        One JSON file with your applications and their history, companies, notes, forwarded emails
        and settings. Yours to keep or take somewhere else.
      </p>
      {/* The card is as tall as Account beside it; its button lines up with "Save name". */}
      <div className="mt-auto pt-5">
        <button
          type="button"
          className="btn-soft"
          aria-disabled={download.isPending}
          onClick={() => {
            if (!download.isPending) download.mutate()
          }}
        >
          <Icon name="download" size={15} />
          {download.isPending ? 'Preparing…' : 'Download my data'}
        </button>
      </div>
      <p role="status" className="sr-only">
        {download.isSuccess ? 'Your data was downloaded.' : ''}
      </p>
      {download.isError && (
        <p role="alert" className="mt-3 text-sm text-berry">
          The export didn’t finish. Try again in a moment.
        </p>
      )}
    </Panel>
  )
}

/** Two steps on purpose: open it, then type your email. There is no undo on the server. */
function DeletePanel({ email }: { email: string }) {
  const remove = useDeleteAccount()
  const billing = useBilling()
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const inputId = useId()
  const matches = typed.trim().toLowerCase() === email.toLowerCase()

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!matches || remove.isPending) return
    remove.mutate(email)
  }

  return (
    <DangerBox>
      <h2 className="text-lg font-bold tracking-tight">Delete your account</h2>
      <p className="mt-1 max-w-[65ch] text-sm leading-relaxed text-bark-700">
        Removes your account, every application and every forwarded email, right away. It can’t be
        undone, so download your data first if you might want it.
      </p>
      {isDemo() ? (
        <p className="mt-4 text-sm text-bark-700">There’s no account to delete in the demo.</p>
      ) : (
        <Swap
          open={open}
          button={
            <DangerButton className="mt-4" onClick={() => setOpen(true)}>
              Delete my account
            </DangerButton>
          }
        >
          <form onSubmit={submit} className="mt-5 border-t border-ember/20 pt-5">
            {billing.data?.state === 'pass' && (
              <p className="mb-4 text-sm font-semibold text-berry">
                Your pass is still active. The days left on it are lost with the account.
              </p>
            )}
            <label htmlFor={inputId} className="label">
              Type <span className="break-all">{email}</span> to confirm
            </label>
            <input
              id={inputId}
              type="email"
              autoComplete="off"
              data-first
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              className="mt-1.5 field"
            />
            <div className="mt-4 grid gap-2">
              <button
                type="submit"
                className="btn-danger w-full aria-disabled:opacity-50"
                aria-disabled={!matches || remove.isPending}
              >
                <Bin />
                {remove.isPending ? 'Deleting…' : 'Delete everything'}
              </button>
              <button
                type="button"
                className="btn-soft w-full"
                onClick={() => {
                  setOpen(false)
                  setTyped('')
                }}
              >
                Keep my account
              </button>
            </div>
            {remove.isError && (
              <p role="alert" className="mt-3 text-sm text-berry">
                Nothing was deleted. Try again in a moment.
              </p>
            )}
          </form>
        </Swap>
      )}
    </DangerBox>
  )
}
