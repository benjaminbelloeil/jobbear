/*
 * One click on the bear: read the job on this page and open JobBear's New application form with
 * it filled in. Nothing is sent or saved here. The job travels after the "#" of the form's
 * address, which browsers never send to a server; the form keeps it and you press Save.
 */
import { formAddress, fromAddress, isOffLimits, JOBBEAR } from './job.js'

chrome.action.onClicked.addListener(async (tab) => {
  let job = fromAddress(tab.url ?? '', tab.title ?? '')
  if (job.url && !isOffLimits(job.url)) {
    try {
      const [answer] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['read-page.js'],
      })
      job = { ...job, ...answer?.result }
    } catch {
      // A page the browser protects (its store, a PDF): the link alone still helps.
    }
  }
  const { address } = await chrome.storage.sync.get({ address: JOBBEAR })
  await chrome.tabs.create({
    url: formAddress(address, job),
    index: tab.index + 1,
    openerTabId: tab.id,
  })
})
