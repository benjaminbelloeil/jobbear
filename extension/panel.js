/*
 * The panel beside the page. It reads the job when you click the bear, asks JobBear whether you
 * already saved it and for a missing description, and saves it when you press Save.
 *
 * LinkedIn and Indeed pages are never read. When you press Apply there and the company's own page
 * opens, the panel reads that one instead: see "Following Apply".
 */
import { fromHighlight } from './highlight.js'
import { formAddress, fromAddress, isOffLimits, similarRole } from './job.js'
import { addresses, ask, offerNewKey } from './jobbear.js'

const $ = (id) => document.getElementById(id)
const FIELDS = ['position', 'company', 'location', 'description']
const ALL_SITES = { origins: ['https://*/*'] }
const IN_WINDOW = location.search === '?window' // it closes when you click the page

let job = null // the page's job: { url, sourceUrl }; the fields hold the rest
let turn = 0 // goes up with each job, so a slow answer about the last one is dropped
let connected = false
let waiting = false // for the website to connect this browser
let existing = null // the application JobBear already has for it
let separate = false // you said it's a different one
let done = false
let lookedFor = '' // the company and role last looked up on the company's job board
let follows = false // you let the panel read the page that Apply opens
let family = new Set() // the job's tab and the tabs opened from it
let pagesRead = new Set() // the company's pages already read for this job

const value = (id) => $(id).value.trim()
/** You have it already, description and all. */
const nothingToAdd = () => Boolean(existing?.has_posting && !separate)
/** A LinkedIn or Indeed job without its description. */
const wantsDescription = () =>
  Boolean(job && !done && isOffLimits(job.url) && !value('description') && !nothingToAdd())

// --- Reading the page ---

const frontTab = async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0]

/** The job on a tab, or null when it isn't a web page or the bear wasn't clicked there. */
async function readTab(tab) {
  const address = fromAddress(tab?.url ?? '', tab?.title ?? '')
  if (!address.url) return null
  const found = { ...address, tabId: tab.id }
  const offLimits = isOffLimits(found.url)
  try {
    const [answer] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      // On LinkedIn and Indeed: text you had highlighted yourself, and nothing else.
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
    job = { url: found.url }
    existing = null
    separate = false
    done = false
    lookedFor = ''
    family = new Set()
    pagesRead = new Set()
    for (const id of FIELDS) $(id).value = ''
    $('remote').checked = Boolean(found.remote)
    $('applied').value = new Date().toLocaleDateString('en-CA') // yyyy-mm-dd, your own today
    $('description-status').textContent = ''
    $('error').textContent = ''
  }
  family.add(found.tabId)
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
  const found = await readTab(await frontTab())
  if (!found) render()
  else if (isCompanysPage(found)) await complete(found)
  else show(found)
}

// --- Following Apply ---

/** Is this the company's own page for the LinkedIn or Indeed job in the panel? */
const isCompanysPage = (found) =>
  wantsDescription() &&
  !isOffLimits(found.url) &&
  // Opened from the job, or you clicked the bear on it.
  (family.has(found.tabId) || Boolean(value('position') && found.position)) &&
  similarRole(value('position'), found.position ?? '')

/** Fill in what the job is missing from the company's page. */
async function complete(found) {
  const mine = turn
  let { description } = found
  let sourceUrl = found.url
  if (!description && connected) {
    // Some job boards don't describe the job for search engines, but JobBear can ask them.
    const asked = { ...seen(), job_url: found.url }
    const answer = await ask('POST', '/posting', asked).catch(() => null)
    description = answer?.posting_text
    sourceUrl = answer?.source_url ?? sourceUrl
  }
  if (mine !== turn || !description || !wantsDescription()) return
  for (const id of ['position', 'company', 'location'])
    if (found[id] && !value(id)) $(id).value = found[id]
  if (found.remote) $('remote').checked = true
  $('description').value = description
  job.sourceUrl = sourceUrl
  sayFound(sourceUrl)
  render()
  void askJobBear()
}

chrome.tabs.onCreated.addListener((tab) => {
  // Not an empty tab you open yourself: what you do there has nothing to do with the job.
  if (family.has(tab.openerTabId) && !/^(chrome|about|edge):/.test(tab.pendingUrl ?? ''))
    family.add(tab.id)
})

chrome.tabs.onUpdated.addListener(async (id, change, tab) => {
  if (!family.has(id) || !tab.url) return
  if (isOffLimits(tab.url)) {
    if ((change.url || change.title) && tab.active) nextJobSoon()
    return
  }
  if (!follows || change.status !== 'complete' || !wantsDescription()) return
  if (pagesRead.has(tab.url)) return
  pagesRead.add(tab.url)
  const mine = turn
  let found = await readTab(tab)
  if (!found?.description) {
    // Some pages load the job a moment later.
    await new Promise((resolve) => setTimeout(resolve, 1500))
    found = await readTab(await chrome.tabs.get(id).catch(() => null))
  }
  if (mine === turn && found && isCompanysPage(found)) await complete(found)
})

let timer = 0
/** You opened another job in the same tab. LinkedIn changes the title just after the address. */
function nextJobSoon() {
  clearTimeout(timer)
  timer = setTimeout(async () => {
    const tab = await frontTab()
    const next = fromAddress(tab?.url ?? '', tab?.title ?? '')
    const isJob = /linkedin\.com\/jobs\/view\/\d|[?&]jk=/.test(next.url ?? '')
    if (isJob && !(done && next.url === job?.url)) show({ ...next, tabId: tab.id })
  }, 1200)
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

/** Is it saved already, and does the company's job board have the description? */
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
  if (!value('description') && !nothingToAdd()) await lookUp(sent, mine)
}

async function lookUp(sent, mine) {
  const status = $('description-status')
  if (!sent.company || !sent.position) {
    status.textContent = follows
      ? 'Press Apply: if the company’s page opens, the rest fills in here.'
      : 'Fill in the role and company, and JobBear looks for it.'
    render()
    return
  }
  const about = `${sent.company}\n${sent.position}\n${sent.location ?? ''}`
  if (about === lookedFor) return
  lookedFor = about
  status.textContent = LOOKING
  render()
  const current = () => mine === turn && about === lookedFor && !done
  try {
    const found = await ask('POST', '/posting', sent)
    if (!current()) return
    if (value('description')) {
      // You pasted it, or the company's page gave it, meanwhile: that one stays.
      if (status.textContent === LOOKING) status.textContent = ''
      return
    }
    $('description').value = found.posting_text
    if (!value('location') && found.location) $('location').value = found.location
    if (found.remote) $('remote').checked = true
    job.sourceUrl = found.source_url
    sayFound(found.source_url)
    render()
  } catch (error) {
    if (!current()) return
    if (error.status === 401) return failed(error)
    if (error.status !== 404) lookedFor = '' // worth another try
    if (value('description')) return
    if (error.status !== 404) status.textContent = error.message
    else if (follows && isOffLimits(job.url))
      status.textContent =
        'Not on the company’s job board. Press Apply: if the company’s page opens, it fills in here.'
    else status.textContent = 'Not on the company’s job board. You can paste it.'
    render()
  }
}
const LOOKING = 'Looking for it on the company’s job board…'

function sayFound(link) {
  const status = $('description-status')
  status.textContent = 'Found on the company’s site. Check that it’s the same job. '
  if (!link) return
  const see = document.createElement('a')
  Object.assign(see, { href: link, target: '_blank', textContent: 'See it' })
  status.append(see)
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

/** JobBear's website does the rest by itself once you are signed in there (site.js). */
async function connect() {
  waiting = true
  render()
  await offerNewKey()
  const { address } = await addresses()
  const openerTabId = (await frontTab())?.id // closing the new tab brings you back to the job
  const { id } = await chrome.tabs.create({ url: `${address}/extension`, openerTabId })
  await chrome.storage.session.set({ connectTab: id })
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
  $('empty').hidden = Boolean(job)
  $('connect').hidden = connected || done
  $('connect-text').hidden = waiting
  $('waiting').hidden = !waiting
  $('form').hidden = !job || done || nothingToAdd()
  $('saved').hidden = !done
  $('existing').hidden = !same || done
  document.querySelector('footer').hidden =
    done || (connected && (!job || (nothingToAdd() && !$('error').textContent)))
  $('save').hidden = !connected || !job || nothingToAdd()
  $('save').textContent = same ? 'Add what’s missing' : 'Save application'
  $('start-connect').hidden = connected
  $('start-connect').textContent = waiting ? 'Open the page again' : 'Connect to JobBear'
  $('use-form').hidden = connected || !job
  // Offered only when it would help: the job board had no answer.
  $('follow').hidden =
    follows ||
    IN_WINDOW ||
    !connected ||
    !wantsDescription() ||
    ['', LOOKING].includes($('description-status').textContent)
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
  render()
})
$('separate').addEventListener('click', () => {
  separate = true
  render()
  $('position').focus()
  void askJobBear()
})
$('saved-separate').addEventListener('click', () => void save({ asSeparate: true }))
// The whole LinkedIn page, copied and pasted here: only the description stays.
$('description').addEventListener('paste', (event) => {
  const found = fromHighlight(event.clipboardData.getData('text/plain'))
  if (!found.position || !found.description) return
  event.preventDefault()
  $('description').value = found.description
  for (const id of ['position', 'company', 'location'])
    if (found[id] && !value(id)) $(id).value = found[id]
  job.sourceUrl = null
  $('description-status').textContent = ''
  render()
  void askJobBear()
})
$('allow').addEventListener('click', async () => {
  follows = await chrome.permissions.request(ALL_SITES)
  if (follows)
    $('description-status').textContent =
      'Press Apply: if the company’s page opens, it fills in here.'
  render()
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
// Connected or disconnected, here or on the website.
let changes = 0
chrome.storage.local.onChanged.addListener(async ({ offer, key }) => {
  if (!offer && !key) return
  const mine = ++changes
  await checkConnection()
  if (mine !== changes) return // connecting changes both: only the last answer counts
  if (connected) waiting = false
  else existing = null
  render()
  void askJobBear()
})

document.body.classList.toggle('window', IN_WINDOW)
follows = await chrome.permissions.contains(ALL_SITES)
await Promise.all([read(), checkConnection()])
render()
void askJobBear()
