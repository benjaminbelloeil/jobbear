/** A fact from legal.ts, or a highlighted blank while it's missing. */
export default function Fact({ value, missing }: { value: string | null; missing: string }) {
  if (value) return <>{value}</>
  return <mark className="rounded-sm bg-honey/40 px-1 text-bark">[{missing}]</mark>
}
