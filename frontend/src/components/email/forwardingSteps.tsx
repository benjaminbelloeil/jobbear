import type { ReactNode } from 'react'

import { gmailFilter, HIRING_SENDERS } from '../../lib/forwardingFilter'
import On from './On'
import type { Sketch } from './ScreenSketch'

export type Provider = 'gmail' | 'outlook' | 'other'
/** Only job email (picked by words), or a copy of everything. */
export type Scope = 'keywords' | 'all'

export interface Step {
  title: string
  body?: ReactNode
  /** What to press, in order. */
  actions?: ReactNode[]
  /** What to do when the screen looks different, or what not to worry about. */
  stuck?: ReactNode
  /** Heading for `stuck`; "If it looks different" unless set. */
  stuckTitle?: string
  sketch?: Sketch
  /** Text this step asks you to paste. */
  paste?: { text: string; label: string }
  /** Words to paste one at a time, for apps that take a single entry per box. */
  words?: string[]
  /** Steps that watch for something to arrive, drawn from GET /forwarding. */
  live?: 'confirm' | 'arrival'
}

function testStep(scope: Scope, keywords: string[]): Step {
  return {
    title: 'Send a test',
    live: 'arrival',
    body: (
      <>
        From another address, send yourself an email
        {scope === 'keywords' && keywords[0] ? (
          <>
            {' '}
            with <On>{keywords[0]}</On> in the subject
          </>
        ) : null}
        . It should show up here within a minute or two.
      </>
    ),
  }
}

export function stepsFor(
  provider: Provider,
  scope: Scope,
  address: string,
  keywords: string[],
): Step[] {
  const pasteAddress = { text: address, label: 'Copy address' }
  const test = testStep(scope, keywords)

  if (provider === 'gmail') {
    const start: Step[] = [
      {
        title: 'Add your JobBear address to Gmail',
        actions: [
          <>
            On a computer, open Gmail. Press the <On>gear</On> at the top right, then{' '}
            <On>See all settings</On>.
          </>,
          <>
            Open the <On>Forwarding and POP/IMAP</On> tab.
          </>,
          <>
            Press <On>Add a forwarding address</On>, paste the address below and press <On>Next</On>
            .
          </>,
          <>
            A small window opens. If Google asks to check it’s you, do that. Then press{' '}
            <On>Proceed</On>, and <On>OK</On>.
          </>,
        ],
        paste: pasteAddress,
        stuck: (
          <>
            See an empty box and no <On>Add a forwarding address</On> button? Don’t type in it: it
            forwards your whole inbox. Go back to your inbox and open the settings from the gear
            again, without reloading the page.
          </>
        ),
        sketch: {
          path: ['Settings', 'Forwarding and POP/IMAP'],
          rows: [
            { kind: 'button', label: 'Add a forwarding address', hot: true },
            { kind: 'field', label: 'Forwarding address', value: address },
            { kind: 'button', label: 'Next', hot: true },
          ],
        },
      },
      {
        title: 'Confirm it’s yours',
        live: 'confirm',
        actions: [
          <>Wait a moment. Gmail emails a confirmation to JobBear, and a button appears below.</>,
          <>
            Press <On>Confirm in Gmail</On>. On the Google page that opens, press <On>Confirm</On>.
          </>,
          <>
            When it says <On>Confirmation Success!</On>, close that page and come back here.
          </>,
        ],
      },
    ]
    if (scope === 'all')
      return [
        ...start,
        {
          title: 'Turn forwarding on',
          actions: [
            <>
              Go back to your Gmail inbox. Press the <On>gear</On>, <On>See all settings</On>, then{' '}
              <On>Forwarding and POP/IMAP</On>. Don’t reload the page.
            </>,
            <>
              Choose <On>Forward a copy of incoming mail to</On> and pick your JobBear address.
            </>,
            <>
              Leave <On>keep Gmail’s copy in the Inbox</On> as it is.
            </>,
            <>
              Press <On>Save Changes</On> at the bottom.
            </>,
          ],
          stuck: (
            <>
              Gmail doesn’t forward spam. If a job email lands there, open it, press{' '}
              <On>Not spam</On> and forward it to your JobBear address yourself.
            </>
          ),
          stuckTitle: 'Good to know',
          sketch: {
            path: ['Settings', 'Forwarding and POP/IMAP'],
            rows: [
              {
                kind: 'choice',
                label: 'Forward a copy of incoming mail to',
                on: true,
                hot: true,
              },
              { kind: 'field', label: 'and', value: 'keep Gmail’s copy in the Inbox' },
              { kind: 'button', label: 'Save Changes', hot: true },
            ],
          },
        },
        test,
      ]
    return [
      ...start,
      {
        title: 'Create a filter',
        actions: [
          <>
            In Gmail’s settings, open the <On>Filters and Blocked Addresses</On> tab.
          </>,
          <>
            Press <On>Create a new filter</On>, near the bottom.
          </>,
          <>
            Paste the text below into <On>Has the words</On>. Leave the other boxes empty.
          </>,
          <>
            Press <On>Create filter</On>, not the big <On>Search</On> button next to it.
          </>,
        ],
        paste: { text: gmailFilter(keywords), label: 'Copy filter' },
        stuck: (
          <>
            <On>Create filter</On> stays gray until there is text in <On>Has the words</On>.
          </>
        ),
        sketch: {
          path: ['Settings', 'Filters and Blocked Addresses'],
          rows: [
            { kind: 'field', label: 'Has the words', value: gmailFilter(keywords), hot: true },
            { kind: 'button', label: 'Create filter', hot: true },
            { kind: 'button', label: 'Search' },
          ],
        },
      },
      {
        title: 'Send matches to JobBear',
        actions: [
          <>
            Tick the box next to <On>Forward it to</On>.
          </>,
          <>
            Open <On>Choose an address</On> next to it and pick your JobBear address. Check the box
            is still ticked: picking the address doesn’t tick it.
          </>,
          <>
            Tick <On>Never send it to Spam</On> too. Gmail doesn’t forward spam, so JobBear would
            miss those emails.
          </>,
          <>
            Press <On>Create filter</On>. If Google asks to check it’s you, do that.
          </>,
        ],
        stuck: (
          <>
            For the next 7 days, Gmail shows a bar saying your filters are forwarding some of your
            email. That’s normal. Emails you already have aren’t forwarded, only new ones. A fake
            job offer that uses these words can now reach your inbox too, so check who sent it.
          </>
        ),
        stuckTitle: 'Good to know',
        sketch: {
          path: ['Settings', 'Filters and Blocked Addresses'],
          rows: [
            { kind: 'choice', label: 'Skip the Inbox (Archive it)' },
            { kind: 'choice', label: 'Forward it to', on: true, hot: true },
            { kind: 'field', label: 'Choose an address', value: address, hot: true },
            { kind: 'choice', label: 'Never send it to Spam', on: true, hot: true },
            { kind: 'button', label: 'Create filter', hot: true },
          ],
        },
      },
      test,
    ]
  }

  if (provider === 'outlook') {
    // One path for both choices: outlook.com's own Forwarding page is missing or locked on
    // many accounts, and a rule can send everything too.
    const everything = scope === 'all'
    return [
      {
        title: 'Add a rule',
        actions: [
          <>
            On outlook.com or in the Outlook app, open <On>Settings</On>, <On>Mail</On>, then{' '}
            <On>Rules</On>.
          </>,
          <>
            Press <On>Add rule</On>.
          </>,
          <>
            In <On>Name your rule</On>, type JobBear. Outlook won’t save a rule without a name.
          </>,
        ],
        sketch: {
          path: ['Settings', 'Mail', 'Rules'],
          rows: [
            { kind: 'button', label: 'Add rule', hot: true },
            { kind: 'field', label: 'Name your rule', value: 'JobBear', hot: true },
          ],
        },
      },
      everything
        ? {
            title: 'Choose every message',
            actions: [
              <>
                Open <On>Add a condition</On>.
              </>,
              <>
                Scroll almost to the end of the list and choose <On>Apply to all messages</On>.
              </>,
            ],
            sketch: {
              path: ['Settings', 'Mail', 'Rules'],
              rows: [
                { kind: 'text', label: 'Add a condition' },
                { kind: 'field', label: 'Condition', value: 'Apply to all messages', hot: true },
              ],
            },
          }
        : {
            title: 'Tell it what to look for',
            actions: [
              <>
                Open <On>Add a condition</On>, scroll down and choose{' '}
                <On>Subject or body includes</On>. Two others look alike: <On>Subject includes</On>{' '}
                and <On>Message body includes</On>.
              </>,
              <>
                Press a word below to copy it, paste it into <On>Enter words to look for</On> and
                press Enter.
              </>,
              <>Do the same for each word. The ones you’ve copied get a tick here.</>,
            ],
            words: keywords,
            sketch: {
              path: ['Settings', 'Mail', 'Rules'],
              rows: [
                { kind: 'text', label: 'Add a condition' },
                {
                  kind: 'field',
                  label: 'Subject or body includes',
                  value: keywords[0] ?? '',
                  hot: true,
                },
              ],
            },
          },
      {
        title: everything ? 'Forward to JobBear' : 'Forward the matches',
        actions: [
          <>
            Open <On>Add an action</On>, scroll down past the delete options and choose{' '}
            <On>Forward to</On>.
          </>,
          <>Paste the address below and press Enter.</>,
          <>
            If Outlook says <On>Sign in and verify your account</On>, press <On>Sign in</On> and
            finish the check in the window that opens. <On>Save</On> stays gray until then.
          </>,
          <>
            Press <On>Save</On> at the bottom right. Your own copy stays in your inbox.
          </>,
        ],
        paste: pasteAddress,
        stuck: (
          <>
            Outlook may say that email forwarding is on. That’s normal. If it refuses to forward,
            your work or school has blocked it: use a personal address.
          </>
        ),
        stuckTitle: 'Good to know',
        sketch: {
          path: ['Settings', 'Mail', 'Rules'],
          rows: [
            { kind: 'text', label: 'Add an action' },
            { kind: 'field', label: 'Forward to', value: address, hot: true },
            { kind: 'button', label: 'Save', hot: true },
          ],
        },
      },
      {
        title: 'Keep job email out of junk',
        actions: [
          <>
            Outlook doesn’t forward junk. In <On>Settings</On>, <On>Mail</On>, open{' '}
            <On>Junk email</On>, then <On>Safe senders and domains</On>.
          </>,
          <>
            Press <On>Add safe sender</On>, paste a hiring site below and press <On>OK</On>. Do the
            same for each one.
          </>,
          <>Add the domain of any company you’re waiting to hear from, like company.com.</>,
        ],
        words: HIRING_SENDERS,
        stuck: (
          <>
            If a job email still lands in junk, forward it to your JobBear address yourself. Moving
            it to your inbox doesn’t send it.
          </>
        ),
        stuckTitle: 'Good to know',
        sketch: {
          path: ['Settings', 'Mail', 'Junk email'],
          rows: [
            { kind: 'text', label: 'Safe senders and domains' },
            { kind: 'button', label: 'Add safe sender', hot: true },
            { kind: 'field', label: 'Safe sender', value: HIRING_SENDERS[0], hot: true },
          ],
        },
      },
      test,
    ]
  }

  return [
    {
      title: scope === 'all' ? 'Find the forwarding setting' : 'Find filters or rules',
      body: (
        <>
          In your email’s settings, look for{' '}
          {scope === 'all' ? (
            <On>Forwarding</On>
          ) : (
            <>
              <On>Filters</On> or <On>Rules</On>
            </>
          )}
          . iCloud, Yahoo, Proton and most work accounts have it. If yours doesn’t, forward single
          emails to your address by hand. That works too.
        </>
      ),
    },
    ...(scope === 'keywords'
      ? [
          {
            title: 'Match these words',
            body: <>Make a rule for when the subject or body contains any of them.</>,
            words: keywords,
          },
        ]
      : []),
    {
      title: 'Forward to JobBear',
      body: (
        <>
          Set it to forward to this address, and choose to keep a copy in your inbox if it asks.
          Spam usually isn’t forwarded: if a job email lands there, forward it yourself.
        </>
      ),
      paste: pasteAddress,
    },
    test,
  ]
}
