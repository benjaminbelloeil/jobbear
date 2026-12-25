import type { ReactNode } from 'react'

import Icon from '../components/Icon'
import PageHeader from '../components/PageHeader'
import { useConnectThisBrowser, useThisBrowser } from '../hooks/useExtension'
import { usePageTitle } from '../hooks/usePageTitle'
import { installedExtension } from '../lib/extensionBridge'
import ExtensionPanel from './settings/ExtensionPanel'

/** Written by scripts/prerender.ts from the extension/ folder. */
const DOWNLOAD = '/jobbear-extension.zip'

/** /extension: get the browser extension, and see whether this browser is connected. */
export default function Extension() {
  usePageTitle('Browser extension')
  const installed = installedExtension() !== null

  return (
    <>
      <PageHeader title="Browser extension" />
      <div className="space-y-6">
        <section className="grid items-center gap-10 overflow-hidden rounded-panel bg-bark p-6 text-birch-50 sm:p-10 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] xl:gap-12">
          <div>
            <h2 className="font-display text-3xl font-bold tracking-tight text-balance sm:text-4xl">
              Save a job without leaving its page
            </h2>
            <p className="mt-3 max-w-prose text-birch-300">
              On a job’s page, click the bear in your toolbar. JobBear fills in the role, company
              and description while you apply.
            </p>
            <div className="mt-7">{installed ? <Connection /> : <Download />}</div>
          </div>
          <Preview />
        </section>

        {installed ? <HowToUse /> : <Install />}
        <ExtensionPanel />
      </div>
    </>
  )
}

function Download() {
  return (
    <>
      <a href={DOWNLOAD} download className="btn-honey hidden lg:inline-flex">
        <Icon name="download" size={16} />
        Download the extension
      </a>
      <p className="mt-3 hidden text-sm text-birch-300 lg:block">
        For Chrome, Edge, Brave and other browsers built on Chrome.
      </p>
      <p className="text-sm font-medium lg:hidden">Open this page on your computer to get it.</p>
    </>
  )
}

function Connection() {
  const here = useThisBrowser()
  const connect = useConnectThisBrowser()

  if (here.isPending || connect.isPending) {
    return <p role="status">Connecting this browser…</p>
  }
  if (here.data?.email) {
    return (
      <p role="status" className="flex items-start gap-3">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-honey text-bark">
          <Icon name="check" size={16} />
        </span>
        <span className="min-w-0">
          <strong className="block font-semibold">This browser is connected</strong>
          <span className="block text-sm wrap-anywhere text-birch-300">
            Jobs are saved to {here.data.email}
          </span>
        </span>
      </p>
    )
  }
  return (
    <>
      <button type="button" onClick={() => connect.mutate()} className="btn-honey">
        Connect this browser
      </button>
      <p role="alert" className="mt-3 text-sm font-medium text-honey empty:hidden">
        {connect.isError
          ? 'It didn’t connect. Reload this page and try again.'
          : (here.isError || here.data?.unknown) && 'JobBear couldn’t check the connection.'}
      </p>
    </>
  )
}

function Install() {
  return (
    <section className="hidden panel p-6 sm:p-8 lg:block">
      <h2 className="text-lg font-bold tracking-tight">Add it to your browser</h2>
      <p className="mt-0.5 max-w-prose text-sm text-bark-500">
        It isn’t in the Chrome Web Store yet, so you add it by hand. It takes about a minute.
      </p>
      <ol className="mt-6 grid gap-6 md:grid-cols-3 md:gap-8">
        <Step number={1} title="Unzip the download">
          Keep the folder somewhere it can stay. Chrome runs the extension from there.
        </Step>
        <Step number={2} title="Turn on Developer mode">
          Open <code className="font-mono text-[0.8125rem] text-bark">chrome://extensions</code>.
          The switch is at the top right.
        </Step>
        <Step number={3} title="Load the folder">
          Click <strong className="font-semibold text-bark">Load unpacked</strong> and choose it.
          This browser then connects by itself.
        </Step>
      </ol>
    </section>
  )
}

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-honey font-display text-sm font-bold text-bark tabular-nums"
      >
        {number}
      </span>
      <div>
        <h3 className="font-semibold">{title}</h3>
        <p className="mt-1 text-sm text-bark-700">{children}</p>
      </div>
    </li>
  )
}

function HowToUse() {
  return (
    <section className="panel p-6 sm:p-8">
      <h2 className="text-lg font-bold tracking-tight">Saving a job</h2>
      <ol className="mt-5 grid gap-6 md:grid-cols-3 md:gap-8">
        <Step number={1} title="Click the bear on the job’s page">
          Can’t see it? Open the puzzle icon in your toolbar and pin JobBear.
        </Step>
        <Step number={2} title="Apply as usual">
          From LinkedIn, the company’s page can fill in the description. Turn that on in the panel.
        </Step>
        <Step number={3} title="Press Save">
          If the confirmation email reaches JobBear, it joins the same application.
        </Step>
      </ol>
    </section>
  )
}

/** A job page with the panel open beside it: what the extension looks like in use. */
function Preview() {
  const line = 'rounded-full bg-birch-200'
  return (
    <div aria-hidden className="select-none">
      <div className="overflow-hidden rounded-xl bg-birch-50 text-bark shadow-[0_30px_60px_-30px_rgb(0_0_0/0.7)]">
        <div className="flex items-center gap-1.5 border-b border-birch-300 bg-birch-200 px-3.5 py-2.5">
          <span className="h-2.5 w-2.5 rounded-full bg-birch-300" />
          <span className="h-2.5 w-2.5 rounded-full bg-birch-300" />
          <span className="h-2.5 w-2.5 rounded-full bg-birch-300" />
          <span className="mx-2 h-5 flex-1 rounded-full bg-birch-50" />
          <img src="/bear-honey.svg" alt="" width={22} height={22} />
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div className="space-y-3 p-4 sm:p-6">
            <div className="h-9 w-9 rounded-control bg-lake-50" />
            <p className="font-display text-base leading-tight font-bold sm:text-lg">
              Backend Engineer
            </p>
            <p className="text-xs text-bark-500">Northwind, Zürich</p>
            <span className="inline-block rounded-full bg-lake px-3.5 py-1.5 text-xs font-semibold text-birch-50">
              Apply
            </span>
            <div className="space-y-2 pt-2">
              <div className={`h-2 w-full ${line}`} />
              <div className={`h-2 w-11/12 ${line}`} />
              <div className={`h-2 w-4/5 ${line}`} />
              <div className={`h-2 w-full ${line}`} />
              <div className={`h-2 w-2/3 ${line}`} />
            </div>
          </div>
          <div className="border-l border-birch-300 bg-white p-4 sm:p-5">
            <p className="flex items-center gap-2 font-display text-sm font-bold">
              <img src="/bear-honey.svg" alt="" width={22} height={22} />
              Save this job
            </p>
            <Filled at={0} label="Role" value="Backend Engineer" />
            <Filled at={1} label="Company" value="Northwind" />
            <Filled
              at={2}
              label="Job description"
              value="You will build the services behind our shipping network, in Python and PostgreSQL."
            />
            <span className="mt-4 block rounded-control bg-honey py-2 text-center text-xs font-semibold">
              Save application
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

/** A field whose text arrives a moment after the one above it. */
function Filled({ at, label, value }: { at: number; label: string; value: string }) {
  return (
    <div className="mt-3">
      <p className="text-[0.6875rem] font-semibold text-bark-700">{label}</p>
      <p className="mt-1 overflow-hidden rounded-lg border border-birch-300 px-2.5 py-1.5 text-xs leading-relaxed">
        <span className="extension-fill block" style={{ animationDelay: `${500 + at * 260}ms` }}>
          {value}
        </span>
      </p>
    </div>
  )
}
