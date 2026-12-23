const MAX_INVITES = 5;
const MAX_INVITE = 100_000; // the API's own limit (integrations/invites.py)

/**
 * The calendar invites (.ics files) in an email, as text. Every other attachment stays here.
 * An API that doesn't know this field yet ignores it, so the two can be deployed in any order.
 */
export function calendarInvites(attachments) {
  const invites = [];
  for (const { mimeType, filename, content } of attachments || []) {
    const type = (mimeType || "").toLowerCase();
    const isInvite =
      type === "text/calendar" ||
      type === "application/ics" ||
      (filename || "").toLowerCase().endsWith(".ics");
    if (!isInvite || !content) continue;
    const size = typeof content === "string" ? content.length : content.byteLength;
    if (size > MAX_INVITE) continue;
    invites.push(typeof content === "string" ? content : new TextDecoder().decode(content));
    if (invites.length === MAX_INVITES) break;
  }
  return invites;
}
