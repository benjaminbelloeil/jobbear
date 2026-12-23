import { useResumes } from '../../hooks/useResumes'
import Select from '../form/Select'
import ResumeUploadButton from './ResumeUploadButton'

/** "Resume sent": pick a version, or upload the PDF right here and have it picked. */
export default function ResumePicker({
  id,
  value,
  onChange,
}: {
  id: string
  /** A resume id, or '' for none. */
  value: string
  onChange: (value: string) => void
}) {
  const resumes = useResumes()
  const versions = resumes.data ?? []
  return (
    <div>
      <Select
        id={id}
        label="Resume sent"
        icon="file"
        placeholder={resumes.isPending ? 'Loading resumes…' : 'Not recorded'}
        value={value}
        onChange={onChange}
        emptyText={
          resumes.isError
            ? 'Your resumes didn’t load. Reload the page to try again.'
            : 'No resumes yet. Upload the one you sent.'
        }
        options={[
          ...(versions.length > 0 ? [{ value: '', label: 'Not recorded' }] : []),
          ...versions.map((resume) => ({
            value: String(resume.id),
            label: resume.name,
            hint: resume.is_default ? 'Your default' : undefined,
          })),
        ]}
      />
      <div className="mt-2">
        <ResumeUploadButton
          label="Upload a PDF"
          className="btn-ghost -ml-2"
          onUploaded={(resume) => onChange(String(resume.id))}
        />
      </div>
    </div>
  )
}
