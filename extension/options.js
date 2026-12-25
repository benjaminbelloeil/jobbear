import { addresses, ask, disconnect, offerNewKey } from './jobbear.js'
import { JOBBEAR } from './job.js'

const $ = (id) => document.getElementById(id)

/** An http(s) address without the slash at its end, or null. */
function tidy(text) {
  try {
    const url = new URL(text.trim())
    return ['http:', 'https:'].includes(url.protocol)
      ? (url.origin + url.pathname).replace(/\/+$/, '')
      : null
  } catch {
    return null
  }
}

$('address').form.addEventListener('input', () => {
  $('status').textContent = ''
})
$('address').form.addEventListener('submit', async (event) => {
  event.preventDefault()
  const before = await addresses()
  const chosen = {
    address: tidy($('address').value),
    api: tidy($('api').value),
  }
  const wrong = ['address', 'api'].find((id) => !chosen[id])
  if (wrong) {
    $('status').textContent = 'Start it with https://'
    $(wrong).focus()
    return
  }
  // site.js connects the browser from JobBear's own pages, so it has to run on this address too.
  const pages = [`${new URL(chosen.address).origin}/*`]
  if (chosen.address !== JOBBEAR) {
    if (!(await chrome.permissions.request({ origins: pages }))) {
      $('status').textContent = 'Not saved: Chrome needs your OK for that address'
      return
    }
  }
  await chrome.scripting.unregisterContentScripts({ ids: ['site'] }).catch(() => {})
  if (chosen.address !== JOBBEAR) {
    await chrome.scripting.registerContentScripts([
      { id: 'site', matches: pages, js: ['site.js'], runAt: 'document_start' },
    ])
  }
  // The key belongs to one JobBear: it must never be sent to another.
  if (chosen.api !== before.api) await offerNewKey()
  await chrome.storage.sync.set(chosen)
  Object.assign($('address'), { value: chosen.address })
  Object.assign($('api'), { value: chosen.api })
  $('status').textContent = 'Saved'
  await showAccount()
})

$('disconnect').addEventListener('click', async () => {
  await disconnect()
  await showAccount()
})

async function showAccount() {
  const account = await ask('GET', '/me').catch(() => null)
  $('account').hidden = !account
  $('email').textContent = account ? `Connected to ${account.email}` : ''
}

const now = await addresses()
$('address').value = now.address
$('api').value = now.api
await showAccount()
