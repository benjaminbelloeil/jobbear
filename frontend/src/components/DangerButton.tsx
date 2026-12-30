import type { ReactNode, Ref } from 'react'

/** A bin whose lid lifts while its button is pointed at (see .bin-lid in index.css). */
export function Bin() {
  return (
    <svg
      viewBox="0 0 24 24"
      width={17}
      height={17}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="shrink-0"
    >
      <g className="bin-lid">
        <path d="M3 6h18" />
        <path d="M8 6V4.500A1.500 1.500 0 0 1 9.500 3h5A1.500 1.500 0 0 1 16 4.500V6" />
      </g>
      <path d="M18.500 9.500 17.800 19a2 2 0 0 1-2 1.900H8.200a2 2 0 0 1-2-1.900L5.500 9.500" />
      <path d="M10 12v5" />
      <path d="M14 12v5" />
    </svg>
  )
}

/**
 * Opens a delete question; a .btn-danger answers it. Red spreads from the middle when you point at
 * it. The label is drawn twice, red on pale and white on red, and the red layer is uncovered over
 * the pale one, so every letter stays readable halfway through.
 */
export default function DangerButton({
  children,
  onClick,
  className = '',
  ref,
}: {
  children: ReactNode
  onClick: () => void
  className?: string
  ref?: Ref<HTMLButtonElement>
}) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      className={`btn-danger-outline w-full ${className}`}
    >
      <Bin />
      {children}
      <span aria-hidden className="danger-fill">
        <Bin />
        {children}
      </span>
    </button>
  )
}
