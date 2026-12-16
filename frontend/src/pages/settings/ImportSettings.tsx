import NotionImport from '../../components/NotionImport'

/** Settings › Import: bring applications in from a Notion export (any time, any number of times). */
export default function ImportSettings() {
  return (
    <section aria-labelledby="import-title" className="max-w-4xl panel p-5 sm:p-6">
      <h2 id="import-title" className="text-lg font-bold tracking-tight">
        Import from Notion
      </h2>
      <p className="mt-0.5 mb-5 max-w-[65ch] text-sm text-bark-500">
        Bring in the applications you tracked in Notion, with their status, dates, links and salary.
        You see what will change before anything is saved, and importing the same file twice adds
        nothing twice.
      </p>
      <NotionImport />
    </section>
  )
}
