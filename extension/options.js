import { JOBBEAR } from './job.js'

const input = document.querySelector('#address')
const status = document.querySelector('#status')

input.value = (await chrome.storage.sync.get({ address: JOBBEAR })).address
input.addEventListener('input', () => {
  status.textContent = ''
})

document.querySelector('form').addEventListener('submit', async (event) => {
  event.preventDefault()
  let url
  try {
    url = new URL(input.value.trim() || JOBBEAR)
  } catch {
    url = null
  }
  if (!url || !['http:', 'https:'].includes(url.protocol)) {
    status.textContent = 'Start it with https://'
    input.focus()
    return
  }
  await chrome.storage.sync.set({ address: url.origin })
  input.value = url.origin
  status.textContent = 'Saved'
})
