/*
 * Runs on JobBear's own website and nowhere else. It lets the page ask three things (background.js
 * answers): is this browser connected, connect it, and "done". That is how the extension connects
 * by itself while you are signed in. The page gets the key's hash, never the key.
 */
document.documentElement.dataset.jobbearExtension = chrome.runtime.getManifest().version

window.addEventListener('message', async ({ source, origin, data }) => {
  if (source !== window || origin !== location.origin || data?.to !== 'jobbear-extension') return
  // No answer when the extension was just updated or removed; the page then stops waiting.
  const answer = await chrome.runtime.sendMessage({ site: data.ask }).catch(() => null)
  window.postMessage({ from: 'jobbear-extension', id: data.id, answer }, origin)
})
