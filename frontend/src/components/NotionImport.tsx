import { type ChangeEvent, type DragEvent, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

import { useNotionImport } from '../hooks/useNotionImport'
import { errorMessage } from '../lib/apiErrors'
import { isDemo } from '../mode'
import type { ImportResult } from '../types'
import Icon from './Icon'

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/** Every row of the file as one bar: new, already here, unreadable. */
function RowsBar({ preview }: { preview: ImportResult }) {
  const parts = [
    { label: 'New', count: preview.created, color: 'bg-honey' },
    { label: 'Already here', count: preview.duplicates, color: 'bg-bark-400' },
    { label: 'Skipped', count: preview.skipped, color: 'bg-berry' },
  ].filter((part) => part.count > 0)
  if (parts.length === 0) return null
  return (
    <div className="mb-4">
      <div aria-hidden className="flex h-3 fill-in gap-0.5 overflow-hidden rounded-full">
        {parts.map((part) => (
          <span key={part.label} className={part.color} style={{ flexGrow: part.count }} />
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-bark-700">
        {parts.map((part) => (
          <li key={part.label} className="flex items-center gap-2">
            <span aria-hidden className={`h-2.5 w-2.5 rounded-[3px] ${part.color}`} />
            {part.label} <span className="font-semibold tabular-nums">{part.count}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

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
  // A file is being dragged over the drop area.
  const [over, setOver] = useState(false)
  const inputId = useId()
  const hintId = useId()

  const read = (chosen: File | null) => {
    commit.reset()
    setFile(chosen)
    if (chosen) preview.mutate({ file: chosen, dryRun: true })
    else preview.reset() // the picker was cancelled: drop the old preview too
  }

  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    if (commit.isPending) return
    const chosen = event.target.files?.[0] ?? null
    // Clear the input so picking the same file again (after fixing it) still fires onChange.
    // The File object we keep stays readable.
    event.target.value = ''
    read(chosen)
  }

  const drop = (event: DragEvent) => {
    event.preventDefault() // or the browser opens the file and leaves the app
    setOver(false)
    const dropped = event.dataTransfer.files[0]
    if (dropped && !commit.isPending && !isDemo()) read(dropped)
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
    <div className="flex w-full flex-1 flex-col">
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
            <Link to="/report" className="font-semibold underline underline-offset-4">
              See what gets you replies
            </Link>
            <button type="button" onClick={startOver} className="underline underline-offset-4">
              Import another file
            </button>
          </p>
        </div>
      )}

      <div
        onDragOver={(event) => {
          event.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        className={`flex flex-col items-center justify-center rounded-control border-2 border-dashed px-5 text-center transition-colors duration-150 ${
          file ? 'py-6' : 'min-h-56 flex-1 py-10'
        } ${over ? 'border-honey-600 bg-honey-50' : 'border-birch-300 bg-white'}`}
      >
        <Icon name="file" size={28} className="text-bark-400" />
        <p className="mt-3 max-w-full truncate font-semibold">
          {file ? file.name : isDemo() ? 'Try it with a sample file' : 'Drop your CSV here'}
        </p>
        <p id={hintId} className="mt-1 mb-4 max-w-[45ch] text-sm text-bark-500">
          {isDemo()
            ? 'The demo runs on sample data, so this imports three made-up applications.'
            : 'You see what will change before anything is saved.'}
        </p>
        {isDemo() ? (
          !file && (
            <button
              type="button"
              className="btn-honey"
              onClick={() => read(new File([], 'applications_all.csv'))}
            >
              <Icon name="upload" size={15} />
              Use the sample file
            </button>
          )
        ) : (
          // The real input stays in the tab order (sr-only, not display:none) and is always
          // mounted, so "Import another file" can focus it. The label is what you see; the
          // ring shows only for keyboard focus. `relative` keeps the sr-only input inside the
          // label, so focusing it can't scroll the page.
          <label
            htmlFor={inputId}
            className={`${file ? 'btn-soft' : 'btn-honey'} relative has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-bark ${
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
        )}
      </div>

      {!done && file && (
        <div className="mt-4">
          {preview.isPending && <p className="text-sm text-bark-500">Reading the file…</p>}
          {preview.isError && (
            <p role="alert" className="rounded-control bg-berry-50 px-4 py-3 text-sm text-berry">
              {errorMessage(preview.error, 'That file couldn’t be read. Try exporting it again.')}
            </p>
          )}
          {plan && (
            <div>
              <p className="mb-3 text-sm font-semibold text-bark">
                Nothing is saved yet. This file:
              </p>
              <RowsBar preview={plan} />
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
