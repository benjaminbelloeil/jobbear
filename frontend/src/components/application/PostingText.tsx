import { useId, useMemo, useState } from 'react'

import { postingBlocks } from '../../lib/postingBlocks'
import Icon from '../Icon'

/** Longer descriptions start folded, so the rest of the page stays within reach. */
const FOLD_OVER = 1200

/** A saved job description, laid out with its headings and lists. */
export default function PostingText({ text }: { text: string }) {
  const id = useId()
  const blocks = useMemo(() => postingBlocks(text), [text])
  const [open, setOpen] = useState(false)
  const folds = text.length > FOLD_OVER

  return (
    <div>
      <div
        id={id}
        role="region"
        aria-label="Saved job posting"
        className={`max-w-[70ch] text-[0.9375rem] leading-relaxed wrap-break-word text-bark-700 ${
          folds && !open
            ? 'max-h-96 overflow-hidden mask-[linear-gradient(to_bottom,black_75%,transparent)]'
            : ''
        }`}
      >
        {blocks.map((block, i) =>
          block.kind === 'heading' ? (
            <h3
              key={i}
              className="mt-7 mb-2 text-base font-bold tracking-tight text-balance text-bark first:mt-0"
            >
              {block.text}
            </h3>
          ) : block.kind === 'list' ? (
            <ul key={i} className="mb-3 list-disc space-y-1.5 pl-5 marker:text-honey-600 last:mb-0">
              {block.items.map((item, n) => (
                <li key={n} className="pl-1">
                  {item}
                </li>
              ))}
            </ul>
          ) : (
            <p key={i} className="mb-3 text-pretty last:mb-0">
              {block.text}
            </p>
          ),
        )}
      </div>
      {folds && (
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls={id}
          className="btn-soft mt-3"
        >
          <Icon name="chevronDown" size={15} className={open ? 'rotate-180' : undefined} />
          {open ? 'Show less' : 'Show the whole description'}
        </button>
      )}
    </div>
  )
}
