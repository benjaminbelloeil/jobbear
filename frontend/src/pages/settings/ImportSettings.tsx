import NotionImport from '../../components/NotionImport'
import Panel from '../../components/Panel'

// Keep in step with backend/app/scripts/import_notion_csv.py.
const COLUMNS: { name: string; becomes: string; required?: boolean }[] = [
  { name: 'Company', becomes: 'The company', required: true },
  { name: 'Position', becomes: 'The role', required: true },
  { name: 'Status', becomes: 'Status, with its history', required: true },
  { name: 'Application Date', becomes: 'The day you applied', required: true },
  { name: 'Next Action', becomes: 'Your next step' },
  { name: 'Source', becomes: 'Where you applied' },
  { name: 'Website', becomes: 'Link to the posting' },
  { name: 'Region', becomes: 'Location, or remote' },
  { name: 'Salary, Needs Sponsorship, OA', becomes: 'A line in your notes' },
]

/** Settings → Import: bring applications in from a Notion export, any number of times. */
export default function ImportSettings() {
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <div className="space-y-6">
        <Panel
          title="Import from Notion"
          icon="upload"
          description="You see what will change before anything is saved."
        >
          <NotionImport />
        </Panel>
        <Panel title="Safe to run twice" icon="shield">
          <ul className="list-disc space-y-2.5 pl-5 text-sm leading-relaxed text-bark-700 marker:text-bark-400">
            <li>An application with the same company, role and date is never added again.</li>
            <li>Importing again fills in details that were empty, and keeps what you entered.</li>
            <li>A row it can’t read is skipped and listed, so you can fix it and retry.</li>
          </ul>
        </Panel>
      </div>
      <Panel
        title="What comes across"
        icon="swap"
        description="Name your Notion columns like this. Others are ignored."
      >
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-birch-200 text-left text-xs text-bark-500">
              <th scope="col" className="pr-4 pb-3 font-medium">
                Notion column
              </th>
              <th scope="col" className="pb-3 font-medium">
                In JobBear
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-birch-200">
            {COLUMNS.map((column) => (
              <tr key={column.name}>
                <th scope="row" className="py-2.5 pr-4 text-left font-semibold">
                  {column.name}
                  {column.required && (
                    <span className="ml-2 text-xs font-normal text-bark-500">required</span>
                  )}
                </th>
                <td className="py-2.5 text-bark-700">{column.becomes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </div>
  )
}
