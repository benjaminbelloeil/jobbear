// Run with: npm test (Node's own test runner, nothing to install).
import assert from "node:assert/strict";
import { test } from "node:test";

import PostalMime from "postal-mime";

import { calendarInvites } from "./invites.js";

const ICS = "BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nSUMMARY:Gespräch\r\nEND:VCALENDAR\r\n";
const base64 = Buffer.from(ICS).toString("base64");

// The shape Google Calendar sends: the invite inline and attached, next to the text.
const EMAIL = [
  "From: Acme <jobs@acme.com>",
  "Subject: Interview",
  'Content-Type: multipart/mixed; boundary="mixed"',
  "",
  "--mixed",
  'Content-Type: multipart/alternative; boundary="alt"',
  "",
  "--alt",
  "Content-Type: text/plain; charset=utf-8",
  "",
  "See you there.",
  "--alt",
  "Content-Type: text/calendar; charset=utf-8; method=REQUEST",
  "Content-Transfer-Encoding: base64",
  "",
  base64,
  "--alt--",
  "--mixed",
  'Content-Type: application/ics; name="invite.ics"',
  'Content-Disposition: attachment; filename="invite.ics"',
  "Content-Transfer-Encoding: base64",
  "",
  base64,
  "--mixed",
  'Content-Type: application/pdf; name="offer.pdf"',
  'Content-Disposition: attachment; filename="offer.pdf"',
  "Content-Transfer-Encoding: base64",
  "",
  "JVBERi0=",
  "--mixed--",
].join("\r\n");

test("invites are read from a real email, and no other attachment is", async () => {
  const parsed = await PostalMime.parse(EMAIL);
  const invites = calendarInvites(parsed.attachments);
  assert.equal(invites.length, 2);
  for (const invite of invites) assert.equal(invite.trim(), ICS.replaceAll("\r\n", "\n").trim());
  assert.equal(parsed.text.trim(), "See you there.");
});

test("an email without attachments, or with a huge invite, sends none", () => {
  assert.deepEqual(calendarInvites(undefined), []);
  const huge = { mimeType: "text/calendar", content: new Uint8Array(200_000).buffer };
  assert.deepEqual(calendarInvites([huge]), []);
});
