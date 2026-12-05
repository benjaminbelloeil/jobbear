import type { CSSProperties } from 'react'

import BearCharacter from './BearCharacter'

const CAPTIONS = ['Opening your den…', 'Reading the latest replies…', 'Lining up your week…']

/**
 * Shown while a page's code loads: the bear reads inside its den while a honey arc circles
 * it, and the caption cycles through what JobBear is doing. Full screen by default;
 * `inline` fills the content area inside the app shell instead.
 */
export default function PageLoader({ inline = false }: { inline?: boolean }) {
  const den = inline ? 112 : 144
  return (
    <div
      className={`grid place-items-center ${inline ? 'min-h-[60vh]' : 'min-h-screen bg-birch'}`}
      role="status"
    >
      <div className="flex view-in flex-col items-center gap-6">
        <div className="relative grid place-items-center" style={{ width: den, height: den }}>
          <span
            aria-hidden
            className="loader-glow absolute inset-2 rounded-full bg-honey/25 blur-xl"
          />
          <span
            aria-hidden
            className="absolute inset-3 rounded-full bg-birch-50 shadow-[0_18px_36px_-18px_rgba(42,31,25,0.45)] ring-1 ring-birch-200"
          />
          <svg aria-hidden viewBox="0 0 100 100" className="loader-orbit absolute inset-0">
            <circle
              cx="50"
              cy="50"
              r="46"
              fill="none"
              className="stroke-birch-200"
              strokeWidth="2"
            />
            <circle
              cx="50"
              cy="50"
              r="46"
              fill="none"
              className="stroke-honey"
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray="70 220"
            />
          </svg>
          <BearCharacter mood="reading" size={inline ? 58 : 76} className="relative" />
        </div>
        <p aria-hidden className="loader-caption grid text-sm font-medium text-bark-500">
          {CAPTIONS.map((text, i) => (
            <span
              key={text}
              className="text-center"
              style={{ '--d': `${i * 2400}ms` } as CSSProperties}
            >
              {text}
            </span>
          ))}
        </p>
        <span className="sr-only">Loading JobBear…</span>
      </div>
    </div>
  )
}
