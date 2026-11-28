import { BRAND } from "./config";
import type { EmailKind, InvState, OutOfScopeKind, QuestionTopic } from "./engine";
import { OOS_LABEL } from "./engine";

// Every outgoing email is a template. The model never writes an email, so a fee in an
// email can only be a number the engine chose.

export const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
export const prettyDate = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
};

/** Every creator email in a thread uses this exact subject, so it always starts with the invite ID. */
export const creatorSubject = (s: Pick<InvState, "invite_id" | "campaign">) => `[${s.invite_id}] ${BRAND.brand} x creator collaboration: ${s.campaign}`;
export const escalationSubject = (inviteId: string) => `ESCALATION [${inviteId}]`;
export const SUMMARY_SUBJECT = "Creator outreach summary";
export const FILE_ERROR_SUBJECT = "Creator outreach: file rejected, nothing was sent";

const firstName = (name: string) => (name.trim() ? name.trim().split(/\s+/)[0] : "there");
const signoff = `Warm regards,\nGlowleaf Creator Desk\non behalf of the Glowleaf Brand Manager`;
const footer = `\n\n—\nIf you'd prefer we don't email you again, just reply "stop".`;

const terms = (s: InvState) =>
  `Campaign: ${s.campaign}\nWhat we'd need: ${s.deliverables}\nPost by: ${prettyDate(s.post_deadline)}`;

export function renderEmail(kind: EmailKind, s: InvState, data: Record<string, unknown> = {}): { subject: string; body: string } {
  const hi = `Hi ${firstName(s.creator_name)},`;
  const fee = typeof data.fee === "number" ? data.fee : s.current_offer;
  switch (kind) {
    case "offer":
      return {
        subject: creatorSubject(s),
        body: `${hi}\n\nGlowleaf would love to collaborate with you on our upcoming campaign.\n\n${terms(s)}\nFee: ${rupees(s.standard_fee)}\n\nCould you reply to let us know if this works for you? If you have a different fee in mind, just tell us the amount.\n\n${signoff}${footer}`,
      };
    case "reminder":
      return {
        subject: creatorSubject(s),
        body: `${hi}\n\nJust a quick nudge on our invitation below, as the campaign is filling up.\n\n${terms(s)}\nFee: ${rupees(s.current_offer)}\n\nA one-line reply is all we need: yes, no, or the fee you have in mind.\n\n${signoff}${footer}`,
      };
    case "clarification":
      return {
        subject: creatorSubject(s),
        body: data.askedForFee
          ? `${hi}\n\nThanks for coming back to us. To move this forward, could you tell us the exact fee you'd be happy with for ${s.deliverables}? Our current offer is ${rupees(s.current_offer)}.\n\n${signoff}${footer}`
          : `${hi}\n\nThanks for your reply. We want to make sure we read it right: are you happy to do ${s.deliverables} for ${rupees(s.current_offer)}?\n\nA simple "yes", "no", or the fee you'd like is perfect.\n\n${signoff}${footer}`,
      };
    case "max_offer":
      return {
        subject: creatorSubject(s),
        body: `${hi}\n\nThank you for telling us your rate. We've checked what we can do, and the most we're able to offer for this campaign is ${rupees(fee)} for ${s.deliverables}.\n\nIf that works for you, just reply "yes" and we'll confirm.\n\n${signoff}${footer}`,
      };
    case "confirm_request":
      return {
        subject: creatorSubject(s),
        body: `${hi}\n\nGood news: ${rupees(fee)} works for us.\n\n${terms(s)}\nFee: ${rupees(fee)}\n\nPlease reply "yes" to confirm and we'll lock it in.\n\n${signoff}${footer}`,
      };
    case "confirmation":
      return {
        subject: creatorSubject(s),
        body: `${hi}\n\nWonderful, you're confirmed.\n\n${terms(s)}\nAgreed fee: ${rupees(fee)}\n\nThe Glowleaf Brand Manager will be in touch with the product and the creative brief.\n\n${signoff}`,
      };
    case "polite_no":
      return {
        subject: creatorSubject(s),
        body: `${hi}\n\nThank you for being open with us. We aren't able to go above ${rupees(s.max_fee)} for this campaign, so we'll have to pass this time. We'd love to work with you on a future campaign.\n\n${signoff}`,
      };
    case "answer":
      return { subject: creatorSubject(s), body: `${hi}\n\nHappy to help.\n\n${answerLines(s, (data.topics as QuestionTopic[]) ?? [])}\n\nOur offer stands at ${rupees(s.current_offer)}. Could you let us know if that works for you?\n\n${signoff}${footer}` };
    case "holding":
      return {
        subject: creatorSubject(s),
        body: `${hi}\n\nThanks for your reply. We've passed ${data.what === "your question" ? "your question" : `your note about ${String(data.what ?? "this")}`} to the Glowleaf Brand Manager, who will come back to you on this thread directly.\n\n${signoff}`,
      };
    case "escalation":
      return { subject: escalationSubject(s.invite_id), body: escalationBody(s, data) };
  }
}

function answerLines(s: InvState, topics: QuestionTopic[]): string {
  const out: string[] = [];
  if (topics.includes("campaign") || topics.includes("product")) out.push(`The campaign is "${s.campaign}".`);
  if (topics.includes("deliverables")) out.push(`What we'd need: ${s.deliverables}.`);
  if (topics.includes("deadline")) out.push(`Posting deadline: ${prettyDate(s.post_deadline)}.`);
  if (topics.includes("fee")) out.push(`The fee on offer is ${rupees(s.current_offer)}.`);
  if (!out.length) out.push(terms(s));
  return out.join("\n");
}

function escalationBody(s: InvState, data: Record<string, unknown>): string {
  const asks = (data.asks as { kind: OutOfScopeKind; quote: string }[] | undefined) ?? [];
  const replyText = typeof data.reply === "string" ? data.reply.trim() : "";
  const quoted = asks.filter((a) => a.quote && a.quote.trim() !== replyText).map((a) => `  "${a.quote}" (${OOS_LABEL[a.kind]})`);
  const lastReply = typeof data.reply === "string" && data.reply ? `\nTheir message:\n${data.reply.split("\n").map((l) => `  > ${l}`).join("\n")}\n` : "";
  return [
    `Invitation ${s.invite_id} needs your decision.`,
    ``,
    `Why: ${String(data.reason ?? s.escalation_reason ?? "needs a manager decision")}`,
    ...(quoted.length ? [``, `What they asked for:`, ...quoted] : []),
    lastReply,
    `Creator: ${s.creator_name || "(no name)"} <${s.creator_email}>`,
    `Campaign: ${s.campaign}`,
    `Deliverables: ${s.deliverables}`,
    `Post by: ${prettyDate(s.post_deadline)}`,
    `Fee on the table: ${rupees(s.current_offer)} (standard ${rupees(s.standard_fee)}, approved max ${rupees(s.max_fee)})`,
    ``,
    `The desk has not agreed to this or turned it down. The creator has been told you will reply.`,
    `To continue, reply to the creator in the thread "[${s.invite_id}] …". This invitation shows as ESCALATED in the summary.`,
    ``,
    `— Glowleaf Creator Desk`,
  ].join("\n");
}

export function summaryBody(lines: string[]): string {
  return lines.join("\n") + "\n";
}

export function fileErrorBody(fileName: string, errors: { sheet?: string; row?: number; field?: string; message: string }[]): string {
  return [
    `The roster "${fileName}" was not accepted, and no email has gone to any creator.`,
    ``,
    `What needs fixing (${errors.length}):`,
    ...errors.map((e, i) => `${i + 1}. ${e.sheet ? `[${e.sheet}${e.row ? `, row ${e.row}` : ""}${e.field ? `, ${e.field}` : ""}] ` : ""}${e.message}`),
    ``,
    `Fix the file and upload it again.`,
    ``,
    `— Glowleaf Creator Desk`,
  ].join("\n");
}
