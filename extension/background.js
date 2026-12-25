import { addresses, ask, connectionMade, keyHash, offerNewKey, readOffer } from './jobbear.js'

/*
 * A click on the bear opens the panel (panel.js saves the job) and tells one that is already open
 * to do the same for this page. The click is also what lets the extension read the page: `activeTab` lasts
 * for this tab, until it goes to another site.
 */
chrome.action.onClicked.addListener((tab) => {
  // Called at once, not after an await: Chrome only opens the panel during the click.
  const opened = chrome.sidePanel?.open({ windowId: tab.windowId })
  void chrome.storage.session.set({ clickedAt: Date.now() }) // for a panel that is just opening
  chrome.runtime.sendMessage({ clicked: tab.windowId }).catch(() => {
    // No panel was open to hear it. The new one reads the page by itself.
  })
  void Promise.resolve(opened)
    .then(() => new Promise((resolve) => setTimeout(resolve, 1500)))
    .then(() => chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] }))
    .catch(() => [])
    .then(async (panels) => {
      if (panels.length > 0) return
      // A browser without side panels: from now on the bear opens a small window instead.
      await chrome.action.setPopup({ popup: 'panel.html?window' })
      await chrome.action.openPopup?.()
    })
    .catch(() => {
      // It couldn't open by itself; the next click does.
    })
})

// Just installed: JobBear's page about the extension connects it, if you are signed in.
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason !== 'install') return
  const { address } = await addresses()
  await chrome.tabs.create({ url: `${address}/extension` })
})

/** What JobBear's website may ask (site.js). */
const ANSWERS = {
  /** The account this browser is connected to, or the hash that would connect it. */
  async hello() {
    if (await readOffer()) return { offer: await keyHash() }
    const account = await ask('GET', '/me').catch((error) => error)
    if (account.email) return { email: account.email }
    // No answer is not the same as not connected.
    return { unknown: account.status !== 401 }
  },
  /** You pressed Connect there. */
  async connect() {
    await offerNewKey()
    return ANSWERS.hello()
  },
  /** JobBear has stored the hash. */
  async connected() {
    await connectionMade()
    const { connectTab } = await chrome.storage.session.get('connectTab')
    // The tab the panel opened has done its job: back to the one with the job in it.
    if (connectTab) {
      await chrome.storage.session.remove('connectTab')
      await chrome.tabs.remove(connectTab).catch(() => {})
    }
    return ANSWERS.hello()
  },
}

chrome.runtime.onMessage.addListener((message, sender, answer) => {
  if (!message.site) return false
  void addresses()
    .then(({ address }) =>
      // Only JobBear's own pages, whatever other site this script might ever run on.
      sender.origin === new URL(address).origin && Object.hasOwn(ANSWERS, message.site)
        ? ANSWERS[message.site]()
        : null,
    )
    .then(answer, () => answer(null))
  return true // the answer comes later
})
