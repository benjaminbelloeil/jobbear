/*
 * The panel beside the page. It reads the job when you click the bear, asks JobBear whether you
 * already saved it and for a missing description, and saves it when you press Save.
 */
import { fromHighlight } from './highlight.js'
import { formAddress, fromAddress, isOffLimits } from './job.js'
import { addresses, ask, codeOf, keyHash } from './jobbear.js'

const $ = (id) => document.getElementById(id)
const FIELDS = ['position', 'company', 'location', 'description']
const HIGHLIGHT_HELP = 'Highlight it on the page, then press “Use highlighted text”.'

let job = null // the page's job: { url, remote, sourceUrl }; the fields hold the rest
let turn = 0 // goes up with each job, so a slow answer about the last one is dropped
let connected = false
let existing = null // the application JobBear already has for it
let separate = false // you said it's a different one
let done = false
let lookedFor = '' // the company and role last looked up on the company's site

const value = (id) => $(id).value.trim()

// --- Reading the page ---

/** The job on the tab in front, or null when the bear wasn't clicked there. */
async function readTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  const found = fromAddress(tab?.url ?? '', tab?.title ?? '')
  if (!found.url) return null
  const offLimits = isOffLimits(found.url)
  try {
    const [answer] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      // On LinkedIn and Indeed: the text you highlighted and nothing else.
      ...(offLimits
        ? { func: () => String(window.getSelection() ?? '') }
        : { files: ['read-page.js'] }),
    })
    if (!offLimits) return { ...found, ...answer?.result }
    const picked = fromHighlight(answer?.result ?? '')
    // The tab's title names the role and company for certain; the highlight fills the rest.
    return { ...picked, ...found, highlighted: Boolean(picked.description) }
  } catch {
    // A page the browser protects (its store, a PDF): the link alone still helps.
    return found
  }
}

/** Put a job in the form. The same job again only adds what's missing and a new highlight. */
function show(found) {
  const again = job?.url === found.url && !done
  if (!again) {
    turn += 1
    job = { url: found.url, remote: false }
    existing = null
    separate = false
    done = false
    lookedFor = ''
    for (const id of FIELDS) $(id).value = ''
    $('remote').checked = Boolean(found.remote)
    $('applied').value = new Date().toLocaleDateString('en-CA') // yyyy-mm-dd, your own today
    $('description-status').textContent = ''
    $('error').textContent = ''
  }
  for (const id of FIELDS) {
    const replaces = id === 'description' && found.highlighted
    if (found[id] && (replaces || !value(id))) $(id).value = found[id]
  }
  if (found.highlighted) {
    job.sourceUrl = null
    $('description-status').textContent = 'Taken from your highlight.'
  }
  render()
  void askJobBear()
}

async function read() {
  const found = await readTab()
  if (found) show(found)
  else render()
}

// --- Asking JobBear ---

/** What JobBear is told about the job. */
const seen = () => ({
  job_url: job.url.length <= 1000 ? job.url : null,
  company: value('company'),
  position: value('position'),
  location: value('location') || null,
})

function failed(error) {
  if (error.status === 401) connected = false
  else $('error').textContent = error.message
  render()
}

/** Is it saved already, and does the company's own site have the description? */
async function askJobBear() {
  if (!connected || !job || done) return
  const mine = turn
  const sent = seen()
  const same = () => mine === turn && JSON.stringify(sent) === JSON.stringify(seen())
  try {
    const { saved } = await ask('POST', '/check', sent)
    if (!same() || done) return
    existing = saved
    render()
  } catch (error) {
    if (mine === turn) failed(error)
    return
  }
  if (!value('description') && !(existing?.has_posting && !separate)) await lookUp(sent, mine)
}

async function lookUp(sent, mine) {
  const status = $('description-status')
  if (!sent.company || !sent.position) {
    status.textContent = `Fill in the role and company and JobBear looks for the description on the company’s site. Or: ${HIGHLIGHT_HELP}`
    return
  }
  const about = `${sent.company}\n${sent.position}\n${sent.location ?? ''}`
  if (about === lookedFor) return
  lookedFor = about
  status.textContent = 'Looking for it on the company’s site…'
  const current = () => mine === turn && about === lookedFor && !done
  try {
    const found = await ask('POST', '/posting', sent)
    if (!current()) return
    if (value('description')) {
      // You pasted or highlighted it meanwhile: yours stays.
      if (status.textContent.startsWith('Looking')) status.textContent = ''
      return
    }
    $('description').value = found.posting_text
    if (!value('location') && found.location) $('location').value = found.location
    if (found.remote) $('remote').checked = true
    job.sourceUrl = found.source_url
    status.textContent = 'Found online. Check that it’s the same job. '
    if (found.source_url) {
      const link = document.createElement('a')
      Object.assign(link, {
        href: found.source_url,
        target: '_blank',
        textContent: 'See it',
      })
      status.textContent = 'Found on the company’s site. Check that it’s the same job. '
      status.append(link)
    }
    render()
  } catch (error) {
    if (!current()) return
    if (error.status === 401) return failed(error)
    if (error.status !== 404) lookedFor = '' // worth another try
    if (value('description')) return
    status.textContent =
      error.status === 404
        ? `Not found on the company’s site. ${HIGHLIGHT_HELP}`
        : `${error.message} Or: ${HIGHLIGHT_HELP}`
  }
}

// --- Saving ---

async function save({ asSeparate = separate } = {}) {
  $('error').textContent = ''
  const missing = ['position', 'company', 'applied'].filter((id) => !value(id))
  for (const id of ['position', 'company', 'applied'])
    $(id).setAttribute('aria-invalid', String(missing.includes(id)))
  if (missing.length > 0) {
    $('error').textContent = 'Fill in the role, company and date.'
    $(missing[0]).focus()
    return
  }
  const mine = turn
  const known = asSeparate ? null : existing
  $('save').disabled = $('saved-separate').disabled = true
  try {
    const saved = await ask('POST', '/applications', {
      ...seen(),
      remote: $('remote').checked,
      applied_at: value('applied'),
      posting_text: value('description') || null,
      posting_source_url: job.sourceUrl ?? null,
      application_id: known?.id ?? null,
      separate: asSeparate,
    })
    if (mine !== turn) return
    done = true
    const what = `${saved.position} at ${saved.company}`
    $('saved-title').textContent = saved.created ? 'Saved' : 'Added to your application'
    $('saved-text').textContent = saved.created
      ? `${what}. If JobBear reads your email, it links the confirmation to this application when it arrives.`
      : `JobBear already had ${what}, so what was missing was added there instead of saving it twice.`
    // If you knew about the other application, you have already said it's the same job.
    $('saved-separate').hidden = saved.created || Boolean(known)
    $('saved-link').href = await applicationLink(saved.id)
    render()
    $('saved').focus()
  } catch (error) {
    if (mine !== turn) return
    if (error.status === 404) existing = null // deleted meanwhile: the next Save adds it
    failed(error)
  } finally {
    $('save').disabled = $('saved-separate').disabled = false
  }
}

const applicationLink = async (id) => `${(await addresses()).address}/applications/${id}`

// --- Connecting ---

let waiting = false

async function connect() {
  const hash = await keyHash()
  $('code').textContent = codeOf(hash)
  const { address } = await addresses()
  await chrome.tabs.create({ url: `${address}/connect-extension#key=${hash}` })
  if (waiting) return
  waiting = true
  render()
  for (let tries = 0; tries < 150 && !connected; tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2000))
    await checkConnection()
  }
  waiting = false
  render()
  void askJobBear()
}

async function checkConnection() {
  try {
    await ask('GET', '/me')
    connected = true
    $('error').textContent = ''
  } catch (error) {
    connected = false
    if (error.status !== 401) $('error').textContent = error.message
  }
}

// --- The page ---

function render() {
  const same = existing && !separate
  const complete = Boolean(same && existing.has_posting) // nothing left to add
  $('empty').hidden = Boolean(job)
  $('connect').hidden = connected || done
  $('connect-text').hidden = waiting
  $('waiting').hidden = !waiting
  $('form').hidden = !job || done || complete
  $('saved').hidden = !done
  $('existing').hidden = !same || done
  document.querySelector('footer').hidden =
    done || (connected && (!job || (complete && !$('error').textContent)))
  $('save').hidden = !connected || !job || complete
  $('save').textContent = same ? 'Add what’s missing' : 'Save application'
  $('start-connect').hidden = connected
  $('start-connect').textContent = waiting ? 'Open the page again' : 'Connect to JobBear'
  $('use-form').hidden = connected || !job
  if (same) {
    const day = new Date(`${existing.applied_at}T12:00`).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
    })
    $('existing-job').textContent =
      `${existing.position} at ${existing.company}, applied ${day}.` +
      (existing.has_posting ? '' : ' It has no job description yet.')
    const { id } = existing
    void applicationLink(id).then((link) => ($('existing-link').href = link))
  }
}

$('form').addEventListener('submit', (event) => {
  event.preventDefault()
  // Enter in a field also lands here, when there is no Save button to press.
  if (!$('save').hidden && !$('save').disabled) void save()
})
for (const id of ['position', 'company', 'location'])
  $(id).addEventListener('change', () => void askJobBear())
$('description').addEventListener('input', () => {
  // Your own text now, not the company's.
  job.sourceUrl = null
  $('description-status').textContent = ''
})
$('separate').addEventListener('click', () => {
  separate = true
  render()
  $('position').focus()
  void askJobBear()
})
$('saved-separate').addEventListener('click', () => void save({ asSeparate: true }))
$('highlight').addEventListener('click', async () => {
  const found = await readTab()
  if (found?.highlighted || (found && found.url !== job.url)) show(found)
  else {
    $('description-status').textContent = found
      ? 'Nothing is highlighted. Select the description on the page first.'
      : 'Go to the job’s page and click the bear there first.'
  }
})
$('start-connect').addEventListener('click', () => void connect())
$('use-form').addEventListener('click', async () => {
  const { address } = await addresses()
  const filled = Object.fromEntries(FIELDS.map((id) => [id, value(id)]))
  const url = formAddress(address, {
    ...filled,
    url: job.url,
    remote: $('remote').checked,
  })
  await chrome.tabs.create({ url })
})
$('settings').addEventListener('click', () => void chrome.runtime.openOptionsPage())

chrome.runtime.onMessage.addListener(({ clicked }) => {
  void chrome.windows.getCurrent().then(({ id }) => {
    if (id === clicked) return read()
  })
})
// Disconnected in the settings, or another address: this panel must notice.
chrome.storage.local.onChanged.addListener(({ key }) => {
  if (key && !key.newValue) {
    connected = false
    existing = null
    render()
  }
})

document.body.classList.toggle('window', location.search === '?window')
await Promise.all([read(), checkConnection()])
render()
void askJobBear()
