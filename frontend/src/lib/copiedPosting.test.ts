import { isAboutJob, linkedInDescription } from './copiedPosting'

// The shape of a real LinkedIn job page after select all and copy, with invented text.
const PAGE = `0 notifications
Home
Jobs
Reactivate Premium: 50% Off

Data Engineer (Verified job)Data Engineer

Nimbus México • Monterrey, Nuevo León, Mexico (Hybrid)

About the job

We build weather tools.



About the company
A small team.
See more on our site: python, sql

… more

Benefits found in job post
Set alert for similar jobs
About the company
Nimbus México
8,609 followers
… more
Rust Engineer
LinkedIn Corporation © 2026`

describe('linkedInDescription', () => {
  it('keeps the description and drops the rest of the page', () => {
    expect(linkedInDescription(PAGE)).toBe(
      'We build weather tools.\n\nAbout the company\nA small team.\nSee more on our site: python, sql',
    )
  })

  it('reads the Spanish page and Windows line ends', () => {
    expect(linkedInDescription('Inicio\r\nAcerca del empleo\r\nHola\r\n… más\r\nPie')).toBe('Hola')
  })

  it.each([
    'Just a description somebody copied',
    'About the job\nNo end in sight',
    'About the job\n… more',
    '',
  ])('leaves other text alone: %j', (text) => {
    expect(linkedInDescription(text)).toBeNull()
  })
})

it('knows whether a page is about this job', () => {
  expect(isAboutJob(PAGE, 'Data Engineer', 'Nimbus Mexico')).toBe(true) // accents don't matter
  expect(isAboutJob(PAGE, 'data engineer', 'Nimbus México')).toBe(true)
  expect(isAboutJob(PAGE, 'Data Engineer', 'Acme')).toBe(false)
  expect(isAboutJob(PAGE, '株', '')).toBe(false)
})
