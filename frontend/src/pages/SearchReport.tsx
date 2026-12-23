import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

import SourceFunnel from '../components/charts/SourceFunnel'
import Icon from '../components/Icon'
import PageHeader from '../components/PageHeader'
import Panel from '../components/Panel'
import { ReportEmpty } from '../components/states/empties'
import PageState from '../components/states/PageState'
import { ReportSkeleton } from '../components/states/skeletons'
import { useSourceStats, useStatsSummary } from '../hooks/useStats'
import { MIN_TO_COMPARE } from '../lib/evidence'
import { buildReport, type SearchReport as Report } from '../lib/report'
import { drawReport, loadReportFonts, REPORT_HEIGHT, REPORT_WIDTH } from '../lib/reportImage'

const FILE_NAME = 'my-job-search.png'

/** Phones and some desktops can hand an image straight to another app; the rest download it. */
function canShareImages(): boolean {
  if (typeof navigator.canShare !== 'function') return false
  return navigator.canShare({ files: [new File([], FILE_NAME, { type: 'image/png' })] })
}

function describe(report: Report): string {
  return `${report.headline} ${report.detail} ${report.total} ${report.total === 1 ? 'application' : 'applications'}, ${report.replied} heard back, ${report.interviewed} reached an interview.`
}

function ReportImage({ report }: { report: Report }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  const [problem, setProblem] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [shareable] = useState(canShareImages)

  useEffect(() => {
    let current = true
    void loadReportFonts().then(() => {
      const ctx = canvasRef.current?.getContext('2d')
      if (!current || !ctx) return
      drawReport(ctx, report)
      setReady(true)
    })
    return () => {
      current = false
    }
  }, [report])

  const makeFile = () =>
    new Promise<File>((resolve, reject) => {
      canvasRef.current?.toBlob((blob) => {
        if (blob) resolve(new File([blob], FILE_NAME, { type: 'image/png' }))
        else reject(new Error('The browser could not make the image'))
      }, 'image/png')
    })

  const download = async () => {
    setProblem(false)
    try {
      const url = URL.createObjectURL(await makeFile())
      const link = document.createElement('a')
      link.href = url
      link.download = FILE_NAME
      link.click()
      // Later, not now: Safari cancels a download whose URL is revoked straight away.
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch {
      setProblem(true)
    }
  }

  const share = async () => {
    setProblem(false)
    setSharing(true) // a second share while the sheet is open is an error
    try {
      await navigator.share({ files: [await makeFile()] })
    } catch (error) {
      // Closing the share sheet is a choice, not a failure.
      if (!(error instanceof DOMException && error.name === 'AbortError')) setProblem(true)
    } finally {
      setSharing(false)
    }
  }

  return (
    <div>
      <canvas
        ref={canvasRef}
        width={REPORT_WIDTH}
        height={REPORT_HEIGHT}
        role="img"
        aria-label={describe(report)}
        className="block h-auto w-full rounded-panel bg-bark"
      />
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex flex-wrap gap-2">
          {shareable && (
            <button
              type="button"
              className="btn-honey"
              disabled={!ready || sharing}
              onClick={share}
            >
              <Icon name="send" size={16} />
              Share image
            </button>
          )}
          <button
            type="button"
            className={shareable ? 'btn-soft' : 'btn-honey'}
            disabled={!ready}
            onClick={download}
          >
            <Icon name="download" size={16} />
            Download image
          </button>
        </div>
        <p className="flex items-center gap-1.5 text-sm text-bark-500">
          <Icon name="lock" size={15} className="shrink-0" />
          Only totals and channels. No companies, job titles or emails.
        </p>
      </div>
      {problem && (
        <p role="alert" className="mt-3 text-sm text-berry">
          The image couldn’t be saved. Try again, or take a screenshot of it.
        </p>
      )}
    </div>
  )
}

/** One finding about the search so far, with an image to share and one thing to do next. */
export default function SearchReport() {
  const summary = useStatsSummary()
  const sources = useSourceStats()
  const report = useMemo(
    () => (summary.data && sources.data ? buildReport(summary.data, sources.data) : null),
    [summary.data, sources.data],
  )

  return (
    <PageState
      isLoading={summary.isPending || sources.isPending}
      error={summary.error ?? sources.error}
      onRetry={() => {
        void summary.refetch()
        void sources.refetch()
      }}
      isEmpty={summary.data?.total === 0}
      skeleton={<ReportSkeleton />}
      empty={<ReportEmpty />}
      what="your report"
    >
      <PageHeader
        title="Search report"
        description="What’s actually getting you replies, in a picture you can share."
        actions={
          <Link to="/dashboard" className="btn-soft">
            Back to dashboard
          </Link>
        }
      />
      {report && sources.data && (
        <div className="grid items-start gap-6 xl:grid-cols-12">
          <div className="min-w-0 xl:col-span-7">
            <ReportImage report={report} />
          </div>
          <div className="min-w-0 space-y-6 xl:col-span-5">
            <Panel title="What to do next" icon="target">
              <p className="text-lg leading-snug font-medium text-balance">{report.nextStep}</p>
            </Panel>
            <Panel title="How JobBear decides" icon="shield">
              <p className="text-sm leading-relaxed text-bark-700">
                With a few applications, one lucky reply changes everything. So JobBear only names a
                winner when two channels have at least {MIN_TO_COMPARE} applications each and the
                gap between them is too big to be likely luck. Until then it says so.
              </p>
            </Panel>
          </div>
          <Panel title="Every channel" icon="funnel" className="xl:col-span-12">
            <SourceFunnel rows={sources.data} />
          </Panel>
        </div>
      )}
    </PageState>
  )
}
