import { useMemo } from 'react'
import { Link } from 'react-router-dom'

import { useResumes, useResumeText } from '../../hooks/useResumes'
import { findSkills, matchSkills } from '../../lib/skills'
import type { Application } from '../../types'
import EmptyState from '../EmptyState'
import KeywordMatch from '../KeywordMatch'
import Panel from '../Panel'

/** The posting's skills against the resume that was sent, or the one thing still missing. */
export default function KeywordPanel({ app }: { app: Application }) {
  return (
    <Panel
      title="Keyword match"
      description="How much of the posting your resume covers."
      className="flex-1"
    >
      <Match app={app} />
    </Panel>
  )
}

function Match({ app }: { app: Application }) {
  const posting = app.posting_text ?? ''
  const namesSkills = useMemo(() => findSkills(posting).length > 0, [posting])
  const resumes = useResumes()
  const resume = resumes.data?.find((row) => row.id === app.resume_id)
  const text = useResumeText(resume, namesSkills)
  const match = useMemo(
    () => (text.data ? matchSkills(posting, text.data) : undefined),
    [posting, text.data],
  )

  if (!posting) {
    return (
      <EmptyState compact title="No posting to compare">
        Save the job description under “The posting” and the match appears here.
      </EmptyState>
    )
  }
  if (!namesSkills) {
    return (
      <EmptyState compact title="No skills found">
        This posting doesn’t name any skill JobBear knows, so there’s nothing to compare.
      </EmptyState>
    )
  }
  if (resumes.isError || text.isError) {
    return (
      <div role="alert">
        <p className="text-sm text-bark-700">Couldn’t read your resume.</p>
        <button
          type="button"
          onClick={() => void (resumes.isError ? resumes.refetch() : text.refetch())}
          className="btn-soft mt-3"
        >
          Try again
        </button>
      </div>
    )
  }
  if (resumes.data && !resume) {
    return (
      <EmptyState compact title="Which resume did you send?">
        {resumes.data.length > 0 ? (
          'Pick it with “Edit details” and JobBear compares it with the posting.'
        ) : (
          <>
            <Link to="/resumes" className="underline underline-offset-2 hover:text-bark">
              Add your resume
            </Link>
            , then pick it with “Edit details”.
          </>
        )}
      </EmptyState>
    )
  }
  if (text.data === '') {
    return (
      <EmptyState compact title="No text in this PDF">
        {resume?.name} looks like a scan or a picture. Replace it with a PDF exported from your
        editor. Some hiring systems can’t read a scan either.
      </EmptyState>
    )
  }
  if (!match || !resume) {
    return (
      <p role="status" className="text-sm text-bark-500">
        Reading your resume…
      </p>
    )
  }
  return <KeywordMatch {...match} resumeName={resume.name} />
}
