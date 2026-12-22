import type { ReactNode } from 'react'

import { gmailFilter } from '../../lib/forwardingFilter'
import On from './On'
import type { Sketch } from './ScreenSketch'

export type Provider = 'gmail' | 'outlook' | 'other'
/** Only job email (picked by words), or a copy of everything. */
export type Scope = 'keywords' | 'all'

export interface Step {
  title: string
  body: ReactNode
  sketch?: Sketch
  /** Text this step asks you to paste. */
  paste?: { text: string; label: string }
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
  const pasteWords = { text: keywords.join(', '), label: 'Copy words' }
  const test = testStep(scope, keywords)

  if (provider === 'gmail') {
    const start: Step[] = [
      {
        title: 'Add your JobBear address to Gmail',
        body: (
          <>
            On a computer, open Gmail and go to <On>Settings</On>, <On>See all settings</On>, then{' '}
            <On>Forwarding and POP/IMAP</On>. Press <On>Add a forwarding address</On> and paste this
            in.
          </>
        ),
        paste: pasteAddress,
        sketch: {
          path: ['Settings', 'Forwarding and POP/IMAP'],
          rows: [
            { kind: 'button', label: 'Add a forwarding address', hot: true },
            { kind: 'field', label: 'Forwarding address', value: address },
          ],
        },
      },
      {
        title: 'Confirm it’s yours',
        live: 'confirm',
        body: (
          <>
            Gmail sends that address a confirmation email. JobBear catches it for you, so there is
            nothing to look for: the button appears right here.
          </>
        ),
      },
    ]
    if (scope === 'all')
      return [
        ...start,
        {
          title: 'Turn forwarding on',
          body: (
            <>
              Reload the same Gmail page. Choose <On>Forward a copy of incoming mail to</On> your
              JobBear address, leave <On>keep Gmail’s copy in the Inbox</On> as it is, and press{' '}
              <On>Save Changes</On> at the bottom.
            </>
          ),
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
        body: (
          <>
            Open <On>Filters and Blocked Addresses</On> and press <On>Create a new filter</On>.
            Paste this into <On>Has the words</On>, then press <On>Create filter</On>. Leave
            forwarding itself disabled: that would send your whole inbox.
          </>
        ),
        paste: { text: gmailFilter(keywords), label: 'Copy filter' },
        sketch: {
          path: ['Settings', 'Filters and Blocked Addresses'],
          rows: [
            { kind: 'field', label: 'Has the words', value: gmailFilter(keywords), hot: true },
            { kind: 'button', label: 'Create filter', hot: true },
          ],
        },
      },
      {
        title: 'Send matches to JobBear',
        body: (
          <>
            Tick <On>Forward it to</On>, pick your JobBear address, and press <On>Create filter</On>{' '}
            again. It applies to new email from now on.
          </>
        ),
        sketch: {
          path: ['Settings', 'Filters and Blocked Addresses'],
          rows: [
            { kind: 'choice', label: 'Skip the Inbox (Archive it)' },
            { kind: 'choice', label: `Forward it to: ${address}`, on: true, hot: true },
            { kind: 'button', label: 'Create filter', hot: true },
          ],
        },
      },
      test,
    ]
  }

  if (provider === 'outlook') {
    if (scope === 'all')
      return [
        {
          title: 'Turn on forwarding',
          body: (
            <>
              On outlook.com or in the Outlook app, open <On>Settings</On>, <On>Mail</On>, then{' '}
              <On>Forwarding</On>. Turn on <On>Enable forwarding</On> and paste this in. If it says
              forwarding is turned off, your work or school has blocked it: use a personal address.
            </>
          ),
          paste: pasteAddress,
          sketch: {
            path: ['Settings', 'Mail', 'Forwarding'],
            rows: [
              { kind: 'choice', label: 'Enable forwarding', on: true, hot: true },
              { kind: 'field', label: 'Forward my email to', value: address, hot: true },
            ],
          },
        },
        {
          title: 'Keep your own copy',
          body: (
            <>
              Tick <On>Keep a copy of forwarded messages</On>, so nothing leaves your inbox, then
              press <On>Save</On>.
            </>
          ),
          sketch: {
            path: ['Settings', 'Mail', 'Forwarding'],
            rows: [
              { kind: 'choice', label: 'Keep a copy of forwarded messages', on: true, hot: true },
              { kind: 'button', label: 'Save', hot: true },
            ],
          },
        },
        test,
      ]
    return [
      {
        title: 'Add a rule',
        body: (
          <>
            On outlook.com or in the Outlook app, open <On>Settings</On>, <On>Mail</On>, then{' '}
            <On>Rules</On>. Press <On>Add new rule</On> and name it JobBear.
          </>
        ),
        sketch: {
          path: ['Settings', 'Mail', 'Rules'],
          rows: [
            { kind: 'button', label: 'Add new rule', hot: true },
            { kind: 'field', label: 'Name', value: 'JobBear' },
          ],
        },
      },
      {
        title: 'Tell it what to look for',
        body: (
          <>
            Under <On>Add a condition</On>, choose <On>Subject includes</On>. Add these one at a
            time, pressing Enter after each.
          </>
        ),
        paste: pasteWords,
        sketch: {
          path: ['Settings', 'Mail', 'Rules'],
          rows: [
            { kind: 'text', label: 'Add a condition' },
            { kind: 'field', label: 'Subject includes', value: keywords.join(', '), hot: true },
          ],
        },
      },
      {
        title: 'Forward the matches',
        body: (
          <>
            Under <On>Add an action</On>, choose <On>Forward to</On>, paste your address and press{' '}
            <On>Save</On>. If Outlook refuses, your work or school has blocked forwarding: use a
            personal address.
          </>
        ),
        paste: pasteAddress,
        sketch: {
          path: ['Settings', 'Mail', 'Rules'],
          rows: [
            { kind: 'text', label: 'Add an action' },
            { kind: 'field', label: 'Forward to', value: address, hot: true },
            { kind: 'button', label: 'Save', hot: true },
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
            body: <>Make a rule for when the subject contains any of them.</>,
            paste: pasteWords,
          },
        ]
      : []),
    {
      title: 'Forward to JobBear',
      body: (
        <>Set it to forward to this address, and choose to keep a copy in your inbox if it asks.</>
      ),
      paste: pasteAddress,
    },
    test,
  ]
}
