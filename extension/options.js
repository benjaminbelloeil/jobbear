import { addresses, ask, forgetKey } from './jobbear.js'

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
  // The key belongs to one JobBear: it must never be sent to another.
  if (chosen.api !== before.api) await forgetKey()
  await chrome.storage.sync.set(chosen)
  Object.assign($('address'), { value: chosen.address })
  Object.assign($('api'), { value: chosen.api })
  $('status').textContent = 'Saved'
  await showAccount()
})

$('disconnect').addEventListener('click', async () => {
  // Without an answer the key is still gone from here, and nobody else ever had it.
  await ask('DELETE', '/me').catch(() => {})
  await forgetKey()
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
