/**
 * The demo's sample resumes as real one-page PDFs, so previews and downloads work there too.
 * Written by hand: a page with two built-in fonts needs no library. ASCII text only.
 */
type Line = [text: string, size: number, bold?: boolean, gapBefore?: number]

const HEADLINES: Record<string, string> = {
  'Full-stack': 'Full-stack Engineer',
  'Data and ML': 'Data and Machine Learning Engineer',
}

function lines(version: string): Line[] {
  return [
    ['Sam Keller', 26, true],
    [HEADLINES[version] ?? 'Backend Engineer', 13, false, 6],
    ['Zurich   |   sam@example.com   |   github.com/example', 10, false, 4],
    ['EXPERIENCE', 11, true, 26],
    ['Backend Engineer Intern, Alpine Parcel', 12, true, 8],
    ['Feb 2026 to Jul 2026', 10],
    ['-  Built a tracking API in Python (FastAPI) used by three internal teams', 10.5, false, 4],
    ['-  Cut the slowest report from 40 to 3 seconds by adding two indexes', 10.5],
    ['-  Wrote the integration tests that now run on every pull request', 10.5],
    ['Working Student, Lakeside Software', 12, true, 14],
    ['Sep 2024 to Jan 2026', 10],
    ['-  Maintained customer import scripts and their documentation', 10.5, false, 4],
    ['-  Moved nightly jobs from one server to Docker containers', 10.5],
    ['PROJECTS', 11, true, 26],
    ['Trail Finder', 12, true, 8],
    ['-  Hiking routes with live weather, React and PostgreSQL, 400 monthly users', 10.5, false, 4],
    ['Chess Clock', 12, true, 14],
    ['-  Offline-first web app with synced timers', 10.5, false, 4],
    ['EDUCATION', 11, true, 26],
    ['BSc Computer Science, 2023 to 2026', 12, true, 8],
    ['SKILLS', 11, true, 26],
    ['Python, SQL, TypeScript, FastAPI, PostgreSQL, Docker, pytest, Git', 10.5, false, 8],
  ]
}

export function samplePdf(version: string): Blob {
  let y = 780
  const content = lines(version)
    .map(([text, size, bold, gap = 0]) => {
      y -= size * 1.35 + gap
      const safe = text.replace(/[\\()]/g, '\\$&')
      return `BT /${bold ? 'B' : 'R'} ${size} Tf 60 ${y.toFixed(1)} Td (${safe}) Tj ET`
    })
    .join('\n')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /R 5 0 R /B 6 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = objects.map((body, i) => {
    const offset = pdf.length
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`
    return offset
  })
  const start = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`
  return new Blob([pdf], { type: 'application/pdf' })
}
