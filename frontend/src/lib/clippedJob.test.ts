import { clearClippedJob, clippedJob, keepClippedJob } from './clippedJob'

const open = (job: unknown) => {
  const text = typeof job === 'string' ? job : encodeURIComponent(JSON.stringify(job))
  window.history.replaceState(null, '', `/applications/new#job=${text}`)
  keepClippedJob()
}

describe('a job sent by the extension', () => {
  afterEach(() => window.history.replaceState(null, '', '/'))

  it('leaves the address and waits until it is cleared', () => {
    open({ url: 'https://acme.com/jobs/1', position: ' Dev ', remote: true, description: 'Hi' })
    expect(window.location.href).not.toContain('#')
    expect(clippedJob()).toEqual({
      job_url: 'https://acme.com/jobs/1',
      position: 'Dev',
      company: '',
      location: '',
      remote: true,
      posting_text: 'Hi',
    })
    clearClippedJob()
    expect(clippedJob()).toBeNull()
  })

  it('trusts nothing in it', () => {
    open({ url: 'javascript:alert(1)', position: 7, company: 'x'.repeat(999), remote: 'yes' })
    expect(clippedJob()).toMatchObject({ job_url: '', position: '', remote: false })
    expect(clippedJob()?.company).toHaveLength(200)
  })

  it.each(['%', 'null', '[]', '%7Bbroken', '{}'])('ignores a broken one: %s', (text) => {
    open(text)
    expect(clippedJob()).toBeNull()
  })

  it('leaves other addresses alone', () => {
    window.history.replaceState(null, '', '/privacy#cookies')
    keepClippedJob()
    expect(window.location.hash).toBe('#cookies')
  })
})
