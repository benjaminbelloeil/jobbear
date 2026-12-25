/*
 * The panel beside the page. A click on the bear reads the job and saves it, unless you have it
 * already or the page doesn't say for certain what the job is; then the form asks. A missing
 * description is looked for afterwards and added to the saved application.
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

let job = null // the page's job: { url, tabId, sure, sourceUrl }; the fields hold the rest
let turn = 0 // goes up with each job, so a slow answer about the last one is dropped
let connected = false
let waiting = false // for the website to connect this browser
let existing = null // the application JobBear already has for it
let separate = false // you said it's a different one
let saved = null // what JobBear answered when this job was saved
let saving = false
let wanted = '' // the link of the job you clicked the bear for: saved as soon as it can be
let lookedFor = '' // the company and role last looked up on the company's job board
let follows = false // you let the panel read the page that Apply opens
let family = new Set() // the job's tab and the tabs opened from it
let pagesRead = new Set() // the company's pages already read for this job

const value = (id) => $(id).value.trim()
/** You have it already, description and all. */
const nothingToAdd = () => Boolean(existing?.has_posting && !separate)
/** A LinkedIn or Indeed job without its description. */
const wantsDescription = () =>
  Boolean(
    job &&
    (!saved || saved.created) &&
    isOffLimits(job.url) &&
    !value('description') &&
    !nothingToAdd(),
  )
/** The page itself names the role and the company: no need to ask you. */
const isSure = () => Boolean(job?.sure && value('position') && value('company'))

// --- Reading the page ---

const frontTab = async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0]

/** The job on a tab, or null when it isn't a web page or the bear wasn't clicked there. */
async function readTab(tab) {
  const address = fromAddress(tab?.url ?? '', tab?.title ?? '')
  if (!address.url) return null
  const found = {
    ...address,
    tabId: tab.id,
    sure: Boolean(address.position && address.company),
  }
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
function show(found, clicked = false) {
  const again = job?.url === found.url && !saved
  if (!again) {
    turn += 1
    job = { url: found.url }
    existing = null
    separate = false
    saved = null
    wanted = ''
    lookedFor = ''
    family = new Set()
    pagesRead = new Set()
    for (const id of FIELDS) $(id).value = ''
    $('remote').checked = Boolean(found.remote)
    $('applied').value = new Date().toLocaleDateString('en-CA') // yyyy-mm-dd, your own today
    $('description-status').textContent = ''
    $('error').textContent = ''
  }
  job.tabId = found.tabId
  job.sure ||= Boolean(found.sure)
  if (clicked) wanted = job.url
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

async function read(clicked) {
  const found = await readTab(await frontTab())
  if (!found) render()
  else if (isCompanysPage(found)) await complete(found)
  else show(found, clicked)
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
  if (saved) await addDescription()
  else void askJobBear()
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
    if (!isJob || (saved && next.url === job?.url)) return
    show({
      ...next,
      tabId: tab.id,
      sure: Boolean(next.position && next.company),
    })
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

/** Is it saved already? If not, save the one you clicked for. Then look for its description. */
async function askJobBear() {
  if (!connected || !job || saved || saving) return
  const mine = turn
  const sent = seen()
  const same = () => mine === turn && JSON.stringify(sent) === JSON.stringify(seen())
  try {
    const answer = await ask('POST', '/check', sent)
    if (!same() || saved || saving) return
    existing = answer.saved
    render()
  } catch (error) {
    if (mine === turn) failed(error)
    return
  }
  if (!existing && wanted === job.url && isSure()) await save()
  else if (!value('description') && !nothingToAdd()) await lookUp(sent, mine)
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
  const current = () => mine === turn && about === lookedFor
  const mySaved = saved
  try {
    const found = await ask('POST', '/posting', sent)
    if (mine !== turn && mySaved?.created) {
      // You are on the next job already. This one still gets its description.
      const { posting_text, source_url } = found
      await attach(mySaved, {
        ...sent,
        posting_text,
        posting_source_url: source_url,
      })
      return
    }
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
    if (saved) await addDescription()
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
  status.textContent = saved
    ? 'Description added from the company’s site. '
    : 'Found on the company’s site. Check that it’s the same job. '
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
  saving = true
  $('save').disabled = $('saved-separate').disabled = true
  try {
    const answer = await ask('POST', '/applications', {
      ...seen(),
      remote: $('remote').checked,
      applied_at: value('applied'),
      posting_text: value('description') || null,
      posting_source_url: job.sourceUrl ?? null,
      application_id: known?.id ?? null,
      separate: asSeparate,
    })
    if (mine !== turn) return
    saved = answer
    wanted = ''
    if (saved.created) existing = null
    const what = `${saved.position} at ${saved.company}`
    const today = value('applied') === new Date().toLocaleDateString('en-CA')
    $('saved-title').textContent = saved.created ? 'Saved' : 'Added to your application'
    $('saved-text').textContent = saved.created
      ? `${what}${today ? ', applied today' : ''}.`
      : `JobBear already had ${what}, so what was missing was added there instead of saving it twice.`
    // If you knew about the other application, you have already said it's the same job.
    $('saved-separate').hidden = saved.created || Boolean(known)
    $('undo').hidden = !saved.created
    $('saved-link').href = await applicationLink(saved.id)
    render()
    $('saved').focus()
  } catch (error) {
    if (mine !== turn) return
    if (error.status === 404) existing = null // deleted meanwhile: the next Save adds it
    failed(error)
  } finally {
    saving = false
    $('save').disabled = $('saved-separate').disabled = false
  }
  // Saved first, so closing the panel or moving on doesn't lose the job.
  if (mine !== turn || !saved?.created) return
  if (value('description')) await addDescription()
  else await lookUp(seen(), mine)
}

/** Fill in what a saved application is missing. */
const attach = (application, more) =>
  ask('POST', '/applications', {
    company: application.company,
    position: application.position,
    applied_at: application.applied_at,
    application_id: application.id,
    ...more,
  })

/** The description arrived after the job was saved. */
async function addDescription() {
  const mine = turn
  const text = value('description')
  if (!saved?.created || saved.has_posting || saving || !text) return
  saving = true
  $('error').textContent = ''
  try {
    const answer = await attach(saved, {
      ...seen(),
      remote: $('remote').checked,
      posting_text: text,
      posting_source_url: job.sourceUrl ?? null,
    })
    if (mine !== turn) return
    saved = { ...answer, created: true }
    if (!job.sourceUrl) $('description-status').textContent = 'Description added.'
    render()
  } catch (error) {
    if (mine === turn) failed(error)
  } finally {
    saving = false
  }
}

/** You aren't applying after all. What was filled in stays, in case you change your mind. */
async function undo() {
  const mine = turn
  $('undo').disabled = true
  $('error').textContent = ''
  try {
    await ask('DELETE', `/applications/${saved.id}`)
    if (mine !== turn) return
    saved = null
    lookedFor = ''
    $('description-status').textContent = 'Removed from JobBear.'
    render()
    $('save').focus()
  } catch (error) {
    if (mine === turn) failed(error)
  } finally {
    $('undo').disabled = false
  }
}

/** The description was another job's. */
async function removeDescription() {
  const mine = turn
  $('error').textContent = ''
  try {
    await ask('DELETE', `/applications/${saved.id}/posting`)
    if (mine !== turn) return
    saved = { ...saved, has_posting: false }
    job.sourceUrl = null
    $('description').value = ''
    $('description-status').textContent = 'Removed. You can paste the right one.'
    render()
    $('description').focus()
  } catch (error) {
    if (mine === turn) failed(error)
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
  const { id } = await chrome.tabs.create({
    url: `${address}/extension`,
    openerTabId,
  })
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
  const canOpenJob =
    !saved && !same && connected && /linkedin\.com\/jobs\/view/.test(job?.url ?? '')
  $('title').textContent = saved ? 'JobBear' : 'Save this job'
  $('empty').hidden = Boolean(job)
  $('connect').hidden = connected || Boolean(saved)
  $('connect-text').hidden = waiting
  $('waiting').hidden = !waiting
  $('form').hidden = !job || nothingToAdd() || (Boolean(saved) && !saved.created)
  // Once saved, only the description may still be missing.
  $('details').hidden = Boolean(saved)
  $('description').hidden = $('description-label').hidden = Boolean(saved?.has_posting)
  $('wrong-description').hidden = !saved?.has_posting || !job.sourceUrl
  $('name-job').hidden = !canOpenJob || Boolean(value('position') && value('company'))
  $('saved').hidden = !saved
  $('existing').hidden = !same || Boolean(saved)
  document.querySelector('footer').hidden =
    connected && !$('error').textContent && (!job || Boolean(saved) || nothingToAdd())
  $('save').hidden = !connected || !job || Boolean(saved) || nothingToAdd()
  $('save').textContent = same ? 'Add what’s missing' : 'Save application'
  $('start-connect').hidden = connected
  $('start-connect').textContent = waiting ? 'Open the page again' : 'Connect to JobBear'
  $('use-form').hidden = connected || !job || Boolean(saved)
  // Offered only when it would help: the job board had no answer.
  $('follow').hidden =
    follows ||
    IN_WINDOW ||
    !connected ||
    !$('name-job').hidden || // one thing at a time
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
// You are filling it in yourself: from here on it is saved when you press Save.
$('form').addEventListener('input', () => (wanted = ''))
for (const id of ['position', 'company', 'location'])
  $(id).addEventListener('change', () => void askJobBear())
$('description').addEventListener('input', () => {
  // Your own text now, not the company's.
  job.sourceUrl = null
  $('description-status').textContent = ''
  render()
})
$('description').addEventListener('change', () => void addDescription())
$('undo').addEventListener('click', () => void undo())
$('wrong-description').addEventListener('click', () => void removeDescription())
$('open-job').addEventListener('click', () => {
  wanted = job.url
  void chrome.tabs.update(job.tabId, { url: job.url })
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
  if (!found.position || !found.description) {
    // Already saved: what you pasted is added at once. The text lands after this event.
    if (saved) setTimeout(addDescription)
    return
  }
  event.preventDefault()
  $('description').value = found.description
  for (const id of ['position', 'company', 'location'])
    if (found[id] && !value(id)) $(id).value = found[id]
  job.sourceUrl = null
  $('description-status').textContent = ''
  render()
  if (saved) void addDescription()
  else void askJobBear()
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
    if (id === clicked) return read(true)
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
// Opened by a click on the bear, or from the browser's own menu, which is no reason to save.
const { clickedAt = 0 } = await chrome.storage.session.get('clickedAt')
const clicked = IN_WINDOW || Date.now() - clickedAt < 10_000
await Promise.all([read(clicked), checkConnection()])
render()
void askJobBear()
