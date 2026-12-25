/*
 * A click on the bear opens the panel (panel.js does the rest) and tells one that is already open
 * to read this page. The click is also what lets the extension read the page: `activeTab` lasts
 * for this tab, until it goes to another site.
 */
chrome.action.onClicked.addListener((tab) => {
  // Called at once, not after an await: Chrome only opens the panel during the click.
  const opened = chrome.sidePanel?.open({ windowId: tab.windowId })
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
