# JobBear browser extension

Click the bear on a job's page and the job is saved, as applied today. A panel opens beside the page
to show it, with **Undo**. If you already saved that job, the panel says so instead.

Works in Chrome 116 or later and browsers built on it. Where a browser has no side panel, the bear
opens a small window instead. Shortcut: `Alt+Shift+J`.

## Try it

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose this `extension/` folder.
3. JobBear opens and connects this browser by itself once you are signed in. Then open a job's page
   and click the bear.

Hosting JobBear yourself? Open **Settings** in the panel, enter your website's address and your
API's address (such as `http://localhost:5173` and `http://localhost:8000`), then press **Connect to
JobBear** in the panel.

## When it saves

- **At once**, when the page itself names the role and company: a LinkedIn job on its own page, or a
  site that describes the job for search engines.
- **When you press Save**, when it would be a guess. On a LinkedIn search page, **Open its page and
  save** does both.
- Opening another job in the same tab fills in the panel but saves nothing until you click.
- A description found later is added to the saved job. **Undo** works for an hour, while nothing else
  has happened to the application.

## What it reads

| Page | What goes into the panel |
|---|---|
| Most job sites and company career pages | Everything the site publishes about the job for search engines |
| LinkedIn, Indeed | The link, and on LinkedIn the role and company from the tab's title. Text you had highlighted yourself is taken too. Nothing else: their terms don't allow tools to read the page |
| Anything else | The link and the page's heading |

**A missing description** comes from the company instead:

1. JobBear looks on the company's own job board (Greenhouse, Lever, Ashby, Workable).
2. If it isn't there, press Apply. When the company's own page opens, the panel reads it there and
   fills in the job you came from. You turn this on once in the panel, because Chrome has to allow it
   for all websites. It reads only pages opened from the job's tab, and only while the description is
   missing.
3. Easy Apply never leaves LinkedIn. Paste the description, or the whole page: only the description
   is kept.

## One job, one application

Save the job and the confirmation email finds it later. If the email came first and JobBear already
added the application, Save completes that one instead of adding a second. Both use the company and
the role (backend: `services/extension.py` and `services/email_applications.py`).

## Privacy

- It reads a page when you click the bear (`activeTab`). If you turned on following Apply, it also
  reads the company's page opened from that job. It reads no other tab and never your history.
- Its random key stays in this browser. `site.js`, which runs only on JobBear's website, hands the
  page the key's SHA-256, and that is all JobBear stores. The key opens the `/extension` routes: add
  a job or undo one just added, check for a saved one, look for a description. It can't read emails, notes or resumes.
- It connects by itself only right after installing or when you press Connect. After a Disconnect it
  stays disconnected.
- Once connected, it sends the job's link, role, company and place to check for it and to look for
  the description. The rest is sent when the job is saved.
- Disconnect in the extension's settings, or in JobBear under Settings, Privacy.

## Files

There is no build step: these are the files that ship.

- `background.js` opens the panel and answers the website · `site.js` runs on the website · `panel.html`, `panel.css`, `panel.js` are the panel
- `job.js` reads the address and title · `read-page.js` reads the page · `highlight.js` reads what
  you highlighted · `jobbear.js` talks to the API · `options.html`, `options.js` are the settings
- Tests: `frontend/scripts/extension.test.ts`, part of `npm test`
- The website's side: `frontend/src/pages/Extension.tsx`, `src/lib/extensionBridge.ts`, and
  `src/lib/clippedJob.ts` for saving through the website's form without connecting
- The icons come from `docs/brand/logo/bear-toolbar.svg` (`docs/brand/export.sh`)

The website offers this folder as a download on `/extension`; its build makes the zip
(`frontend/scripts/zip.ts`).

To make the file for the Chrome Web Store, from the root of the repository:

```bash
git archive --format=zip --output=jobbear-extension.zip HEAD:extension
```
