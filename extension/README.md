# JobBear browser extension

Click the bear on a job's page and a panel opens beside it, already filled in. Apply with the panel
open, then press **Save application**. If you already saved that job, the panel says so.

Works in Chrome 116 or later and browsers built on it. Where a browser has no side panel, the bear
opens a small window instead. Shortcut: `Alt+Shift+J`.

## Try it

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose this `extension/` folder.
3. Open a job's page, click the bear and press **Connect to JobBear** (once per browser).

Hosting JobBear yourself? Open **Settings** in the panel and enter your website's address and your
API's address (such as `http://localhost:5173` and `http://localhost:8000`).

## What it reads

| Page | What goes into the panel |
|---|---|
| Most job sites and company career pages | Everything the site publishes about the job for search engines |
| LinkedIn, Indeed | The link, the text you highlight, and on LinkedIn the role and company from the tab's title. Nothing else: their terms don't allow tools to read the page |
| Anything else | The link and the page's heading |

**A missing description** is looked for on the company's own job board (Greenhouse, Lever, Ashby,
Workable). If it isn't there, highlight it on the page and press **Use highlighted text**. On a
LinkedIn search page you can start the highlight at the job's title: the role, company and place are
filled in too.

## One job, one application

Save the job and the confirmation email finds it later. If the email came first and JobBear already
added the application, Save completes that one instead of adding a second. Both use the company and
the role (backend: `services/extension.py` and `services/email_applications.py`).

## Privacy

- It reads a page only when you click, and only that page (`activeTab`). It can't see your other
  tabs or your history.
- Connecting makes a random key that stays in this browser. JobBear stores only its SHA-256. The key
  opens the `/extension` routes: add a job, check for a saved one, look for a description. It can't
  read emails, notes or resumes.
- Once connected, it sends the job's link, role, company and place to check for it and to look for
  the description. The rest is sent when you press Save.
- Disconnect in the extension's settings, or in JobBear under Settings, Privacy.

## Files

There is no build step: these are the files that ship.

- `background.js` opens the panel · `panel.html`, `panel.css`, `panel.js` are the panel
- `job.js` reads the address and title · `read-page.js` reads the page · `highlight.js` reads what
  you highlighted · `jobbear.js` talks to the API · `options.html`, `options.js` are the settings
- Tests: `frontend/scripts/extension.test.ts`, part of `npm test`
- The website's side: `frontend/src/pages/ConnectExtension.tsx`, and `src/lib/clippedJob.ts` for
  saving through the website's form without connecting

To make the file for the Chrome Web Store, from the root of the repository:

```bash
git archive --format=zip --output=jobbear-extension.zip HEAD:extension
```
