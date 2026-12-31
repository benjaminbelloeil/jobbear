/** A company's first letter on a tile, to find it in a list. Decorative: its name is beside it. */
export default function CompanyTile({ name }: { name: string }) {
  return (
    <span aria-hidden className="icon-tile h-10 w-10 font-display text-base font-bold text-bark">
      {(Array.from(name.trim())[0] ?? '?').toUpperCase()}
    </span>
  )
}
