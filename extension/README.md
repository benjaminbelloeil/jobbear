# JobBear browser extension

Click the bear on a job's page and JobBear's **New application** form opens with the link, role,
company, location and description filled in. Check it, press Save.

Works in Chrome and browsers built on it (Edge, Brave, Arc, Dia, Opera). Shortcut: `Alt+Shift+J`.

## Try it

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose this `extension/` folder.
3. Open a job's page and click the bear.

Hosting JobBear yourself? Right-click the bear, choose **Options** and enter your address.

## What it reads

| Page | What goes into the form |
|---|---|
| Most job sites and company career pages | Everything the site publishes about the job for search engines |
| Greenhouse, Lever, Ashby, Workable | The same, and JobBear fills any gaps from the link |
| LinkedIn, Indeed | The link, and on LinkedIn the role and company from the tab's title. Their terms don't allow tools to read the page, so paste the description yourself |
| Anything else | The link and the page's heading |

Highlight text before you click and it is used as the description (not on LinkedIn or Indeed).

## Privacy

- It reads a page only when you click, and only that page (`activeTab`). It can't see your
  other tabs or your history.
- It sends nothing. The job is placed after the `#` in the form's address, a part that browsers
  don't send to servers. JobBear gets it when you press Save.
- It has no access to your JobBear account. `storage` holds one setting: your JobBear address.

## Files

There is no build step: these are the files that ship.

- `background.js` runs on the click · `job.js` reads the address and title · `read-page.js` reads
  the page · `options.html` and `options.js` are the settings
- Tests: `frontend/scripts/extension.test.ts`, part of `npm test`
- The receiving side: `frontend/src/lib/clippedJob.ts`

To make the file for the Chrome Web Store, from the root of the repository:

```bash
git archive --format=zip --output=jobbear-extension.zip HEAD:extension
```
