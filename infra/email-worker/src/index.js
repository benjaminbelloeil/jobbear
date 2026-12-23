// Cloudflare Email Worker: turns each forwarded email into the JSON that
// POST /emails/inbound expects (backend/tests/fixtures/inbound_email.json) and sends it
// with the shared secret. Template only: see README.md for what to set up.
import PostalMime from "postal-mime";

import { calendarInvites } from "./invites.js";

const MAX_TEXT = 20_000; // more than any job email says; don't ship huge bodies
const MAX_HTML = 200_000; // for its links, and for the text of an HTML-only email

function toIsoDate(header) {
  const parsed = header ? new Date(header) : new Date();
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

export default {
  async email(message, env, ctx) {
    const parsed = await PostalMime.parse(message.raw);
    const headers = message.headers;

    const payload = {
      // The email's own Message-ID header: the API dedupes on it.
      message_id: headers.get("message-id") || `<missing-${crypto.randomUUID()}@jobbear>`,
      sender: headers.get("from") || message.from,
      subject: headers.get("subject") || "",
      received_at: toIsoDate(headers.get("date")),
      reply_to: headers.get("reply-to"),
      // Empty for an HTML-only email: the API turns the HTML into text itself. Stripping the
      // tags here left the <style> rules in, and the AI read CSS instead of the email.
      text: (parsed.text || "").slice(0, MAX_TEXT),
      html: (parsed.html || "").slice(0, MAX_HTML),
      invites: calendarInvites(parsed.attachments),
      // The address Cloudflare delivered it to (the envelope recipient, not the To header,
      // which still says the user's own Gmail after forwarding). The API uses it to pick
      // the account: u-<token>@in.jobbear.org belongs to exactly one user.
      recipient: message.to,
    };

    const response = await fetch(`${env.API_URL}/emails/inbound`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Inbound-Secret": env.INBOUND_EMAIL_SECRET,
      },
      body: JSON.stringify(payload),
    });

    // 404 = no account has this address: refuse it so the sender gets a bounce, and never
    // forward it to the fallback (that would hand a stranger's email to the operator).
    if (response.status === 404) {
      message.setReject("No JobBear account has this address");
      return;
    }

    // 201 = stored, 200 = already stored. Anything else: don't lose the email.
    if (response.status !== 200 && response.status !== 201) {
      // Never log the body; the Message-ID is enough to find it again.
      console.error(`Inbound API answered ${response.status} for ${payload.message_id}`);
      if (env.FALLBACK_ADDRESS) {
        await message.forward(env.FALLBACK_ADDRESS);
      } else {
        message.setReject(`JobBear intake unavailable (${response.status})`);
      }
    }
  },
};
