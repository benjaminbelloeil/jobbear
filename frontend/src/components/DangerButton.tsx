import type { ReactNode } from 'react'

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
 * Opens a delete question; a .btn-danger answers it. A deeper red spreads from where the pointer
 * came in, like an ember catching, while the bin's lid lifts.
 */
export default function DangerButton({
  children,
  onClick,
  className = '',
}: {
  children: ReactNode
  onClick: () => void
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      onPointerEnter={(event) => {
        const box = event.currentTarget.getBoundingClientRect()
        event.currentTarget.style.setProperty('--x', `${event.clientX - box.left}px`)
        event.currentTarget.style.setProperty('--y', `${event.clientY - box.top}px`)
      }}
      className={`btn-danger btn-ember w-full ${className}`}
    >
      <Bin />
      {children}
    </button>
  )
}
