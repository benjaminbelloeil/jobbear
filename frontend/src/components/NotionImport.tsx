import { type ChangeEvent, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

import { useNotionImport } from '../hooks/useNotionImport'
import { errorMessage } from '../lib/apiErrors'
import { isDemo } from '../mode'
import type { ImportResult } from '../types'
import Icon from './Icon'

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/** What the file would do, in plain sentences. Only lines with something to say. */
function PreviewSummary({ preview }: { preview: ImportResult }) {
  const lines: string[] = []
  if (preview.created) {
    lines.push(
      `Adds ${plural(preview.created, 'application', 'applications')}` +
        (preview.companies_created
          ? `, with ${plural(preview.companies_created, 'new company', 'new companies')}.`
          : '.'),
    )
  }
  if (preview.duplicates) {
    lines.push(
      `${plural(preview.duplicates, 'row is', 'rows are')} already in JobBear` +
        (preview.filled
          ? `; fills in missing details on ${preview.filled} of them.`
          : ' and will be left as they are.'),
    )
  }
  if (preview.skipped) {
    lines.push(`${plural(preview.skipped, 'row', 'rows')} can’t be read and will be skipped.`)
  }
  return (
    <ul className="space-y-1 text-sm leading-relaxed text-bark-700">
      {lines.map((line) => (
        <li key={line} className="flex gap-2">
          <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-bark-400" />
          {line}
        </li>
      ))}
    </ul>
  )
}

function Warnings({ warnings }: { warnings: ImportResult['warnings'] }) {
  if (!warnings.length) return null
  return (
    <details className="mt-3 text-sm text-bark-500">
      <summary className="cursor-pointer font-semibold text-bark-700">
        {plural(warnings.length, 'note', 'notes')} on specific rows
      </summary>
      <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto pr-2">
        {warnings.map((warning) => (
          <li key={`${warning.row}-${warning.message}`} className="break-words">
            <span className="tabular-nums">Row {warning.row}:</span> {warning.message}
          </li>
        ))}
      </ul>
    </details>
  )
}

/**
 * Import a Notion "DB Applications" CSV: choose the file → see what it would do → confirm.
 * The preview is a dry run on the server (nothing saved); confirming sends the same file
 * again for real. Re-importing is safe: rows already here are skipped.
 */
export default function NotionImport() {
  const preview = useNotionImport()
  const commit = useNotionImport()
  const [file, setFile] = useState<File | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const inputId = useId()
  const hintId = useId()

  if (isDemo()) {
    return (
      <p className="text-sm text-bark-500">
        Importing works in your own JobBear. The demo runs on sample data.
      </p>
    )
  }

  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    if (commit.isPending) return
    const chosen = event.target.files?.[0] ?? null
    // Clear the input so picking the same file again (after fixing it) still fires onChange.
    // The File object we keep stays readable.
    event.target.value = ''
    commit.reset()
    setFile(chosen)
    if (chosen) preview.mutate({ file: chosen, dryRun: true })
    else preview.reset() // the picker was cancelled: drop the old preview too
  }

  const startOver = () => {
    preview.reset()
    commit.reset()
    setFile(null)
    inputRef.current?.focus()
  }

  const plan = preview.data
  const hasWork = plan ? plan.created > 0 || plan.filled > 0 : false
  const done = commit.data

  // One short sentence for screen readers. The region is always mounted, so changes to it
  // are announced; the detailed preview (with every row note) is not read out on its own.
  const announcement = done
    ? `Imported ${plural(done.created, 'new application', 'new applications')}.`
    : preview.isPending
      ? 'Reading the file…'
      : plan
        ? `Preview ready: ${plural(plan.created, 'application', 'applications')} to add. Nothing is saved yet.`
        : ''

  return (
    <div className="w-full">
      <p className="sr-only" role="status">
        {announcement}
      </p>

      {done && (
        <div className="mb-4 rounded-control bg-pine-50 px-4 py-3 text-sm text-pine-700">
          <p className="font-semibold">
            Imported: {plural(done.created, 'new application', 'new applications')}
            {done.filled ? `, details filled in on ${done.filled}` : ''}.
          </p>
          <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            <Link to="/applications" className="font-semibold underline underline-offset-4">
              See your applications
            </Link>
            <button type="button" onClick={startOver} className="underline underline-offset-4">
              Import another file
            </button>
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {/* The real input stays in the tab order (sr-only, not display:none) and is always
            mounted, so "Import another file" can focus it. The label is what you see; the
            ring shows only for keyboard focus. `relative` keeps the sr-only input inside the
            label, so focusing it can't scroll the page. */}
        <label
          htmlFor={inputId}
          className={`btn-soft relative has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-bark ${
            commit.isPending ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
          }`}
        >
          <Icon name="upload" size={15} />
          {file && !done ? 'Choose another file' : 'Import from Notion (CSV)'}
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            accept=".csv,text/csv"
            onChange={choose}
            disabled={commit.isPending}
            aria-describedby={hintId}
            className="sr-only"
          />
        </label>
        {file && !done && (
          <span className="min-w-0 truncate text-sm text-bark-500">{file.name}</span>
        )}
      </div>
      <p id={hintId} className="mt-2 max-w-[65ch] text-sm text-bark-500">
        In Notion, open your applications database: ••• → Export → Markdown &amp; CSV. Unzip it and
        pick the file ending in <span className="font-mono">_all.csv</span>.
      </p>

      {!done && (
        <div className="mt-4">
          {preview.isPending && <p className="text-sm text-bark-500">Reading the file…</p>}
          {preview.isError && (
            <p role="alert" className="rounded-control bg-berry-50 px-4 py-3 text-sm text-berry">
              {errorMessage(preview.error, 'That file couldn’t be read. Try exporting it again.')}
            </p>
          )}
          {plan && (
            <div className="rounded-control bg-birch-50 px-4 py-4 ring-1 ring-birch-200">
              <p className="mb-2 text-sm font-semibold text-bark">
                Nothing is saved yet. This file:
              </p>
              <PreviewSummary preview={plan} />
              {!hasWork && (
                <p className="mt-2 text-sm text-bark-700">
                  Everything in it is already in JobBear.
                </p>
              )}
              <Warnings warnings={plan.warnings} />
            </div>
          )}
        </div>
      )}

      {!done && plan && file && hasWork && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn-honey"
            aria-disabled={commit.isPending}
            onClick={() => {
              if (!commit.isPending) commit.mutate({ file, dryRun: false })
            }}
          >
            {commit.isPending
              ? 'Importing…'
              : plan.created
                ? `Import ${plural(plan.created, 'application', 'applications')}`
                : 'Fill in the missing details'}
          </button>
          <button type="button" className="btn-ghost" onClick={startOver}>
            Cancel
          </button>
        </div>
      )}
      {commit.isError && (
        <p role="alert" className="mt-3 text-sm text-berry">
          {errorMessage(commit.error, 'The import didn’t go through. Nothing was changed.')}
        </p>
      )}
    </div>
  )
}
