import Icon from '../../components/Icon'
import NotionImport from '../../components/NotionImport'

// Keep in step with backend/app/scripts/import_notion_csv.py.
const REQUIRED = [
  { name: 'Company', becomes: 'The company', example: 'Juniper Labs' },
  { name: 'Position', becomes: 'The role', example: 'Backend Engineer Intern' },
  { name: 'Status', becomes: 'Status, with its history', example: 'Interviewed' },
  { name: 'Application Date', becomes: 'The day you applied', example: 'December 4, 2026' },
]
const OPTIONAL = [
  { name: 'Next Action', becomes: 'Your next step' },
  { name: 'Source', becomes: 'Where you applied' },
  { name: 'Website', becomes: 'Link to the posting' },
  { name: 'Region', becomes: 'Location, or remote' },
  { name: 'Salary', becomes: 'A line in your notes' },
  { name: 'Needs Sponsorship', becomes: 'A line in your notes' },
  { name: 'OA', becomes: 'A line in your notes' },
]
const EXPORT_STEPS = [
  <>Open your applications database in Notion.</>,
  <>
    Click <b className="font-semibold text-birch-50">•••</b>, then{' '}
    <b className="font-semibold text-birch-50">Export</b>, then{' '}
    <b className="font-semibold text-birch-50">Markdown &amp; CSV</b>.
  </>,
  <>
    Unzip it and pick the file ending in <b className="font-semibold text-birch-50">_all.csv</b>.
  </>,
]

/** Settings → Import: bring applications in from a Notion export, any number of times. */
export default function ImportSettings() {
  return (
    <div className="space-y-6">
      <section
        aria-labelledby="import-title"
        className="grid overflow-hidden rounded-panel lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
      >
        <div className="bg-bark p-6 text-birch-50 sm:p-7">
          <h2 id="import-title" className="text-2xl font-bold tracking-tight sm:text-3xl">
            Bring your Notion list
          </h2>
          <ol className="mt-5 space-y-4 text-sm leading-relaxed text-birch-300">
            {EXPORT_STEPS.map((step, i) => (
              <li key={i} className="flex gap-3">
                <span
                  aria-hidden
                  className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-honey text-xs font-bold text-bark"
                >
                  {i + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="flex min-w-0 flex-col rounded-b-panel border border-t-0 border-birch-200 bg-birch-50 p-5 sm:p-6 lg:rounded-l-none lg:rounded-r-panel lg:border-t lg:border-l-0">
          <NotionImport />
        </div>
      </section>

      <section aria-labelledby="columns-title" className="panel">
        <div className="p-5 sm:p-6">
          <h2 id="columns-title" className="text-lg font-bold tracking-tight">
            What comes across
          </h2>
          <p className="mt-0.5 text-sm text-bark-500">
            Name your Notion columns like this. Any others are ignored.
          </p>
        </div>
        <div className="overflow-x-auto border-t border-birch-200">
          <table className="w-full min-w-2xl table-fixed text-sm">
            <caption className="sr-only">The four columns every row needs, with an example</caption>
            <thead>
              <tr className="bg-birch text-left">
                {REQUIRED.map((column) => (
                  <th
                    key={column.name}
                    scope="col"
                    className="border-r border-birch-200 px-5 py-3 font-semibold last:border-r-0"
                  >
                    {column.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="border-y border-birch-200 bg-white">
                {REQUIRED.map((column) => (
                  <td
                    key={column.name}
                    className="truncate border-r border-birch-200 px-5 py-3 last:border-r-0"
                  >
                    {column.example}
                  </td>
                ))}
              </tr>
              <tr>
                {REQUIRED.map((column) => (
                  <td key={column.name} className="px-5 py-3 align-top text-bark-700">
                    <span className="flex items-start gap-2">
                      <Icon name="check" size={15} className="mt-0.5 text-pine" />
                      {column.becomes}
                    </span>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <div className="border-t border-birch-200 p-5 sm:p-6">
          <h3 className="font-sans text-sm font-semibold">Optional columns</h3>
          <dl className="mt-3 grid gap-x-10 sm:grid-cols-2">
            {OPTIONAL.map((column) => (
              <div
                key={column.name}
                className="flex items-baseline justify-between gap-4 border-b border-birch-200 py-2.5 text-sm"
              >
                <dt className="font-medium">{column.name}</dt>
                <dd className="text-right text-bark-500">{column.becomes}</dd>
              </div>
            ))}
          </dl>
        </div>
        <p className="border-t border-birch-200 px-5 py-4 text-sm leading-relaxed text-bark-700 sm:px-6">
          <span className="font-semibold text-bark">Safe to run twice.</span> An application with
          the same company, role and date is never added again. A second import only fills in
          details that were empty.
        </p>
      </section>
    </div>
  )
}
