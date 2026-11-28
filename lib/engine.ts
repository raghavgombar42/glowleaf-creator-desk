import { LIMITS, TIMING, type FinalStatus } from "./config";

// The negotiation rules, as pure functions. No I/O, no model, no clock of its own.
// The reader (AI or rules) only produces a Reading; every money decision is made here.

export type Ask = "offer" | "reminder" | "clarification" | "max_offer" | "confirm_request" | "answer" | "holding";

export type InvState = {
  invite_id: string;
  creator_name: string;
  creator_email: string;
  campaign: string;
  deliverables: string;
  post_deadline: string;
  manager_email: string;
  standard_fee: number;
  max_fee: number;
  phase: "queued" | "waiting" | "closed";
  last_ask: Ask | null;
  /** Fee currently on the table from Glowleaf. Never above max_fee. */
  current_offer: number;
  max_offer_used: boolean;
  clarification_used: boolean;
  reminder_sent: boolean;
  questions_answered: number;
  ever_replied: boolean;
  status: FinalStatus | null;
  agreed_fee: number | null;
  closed_reason: string | null;
  escalation_reason: string | null;
};

export type OutOfScopeKind =
  | "exclusivity"
  | "usage_rights"
  | "advance_payment"
  | "deadline_change"
  | "deliverables_change"
  | "other_terms";

export type QuestionTopic = "campaign" | "product" | "deliverables" | "deadline" | "fee" | "payment" | "other";

export type Reading = {
  intent: "accept" | "counter" | "decline" | "question" | "unclear" | "opt_out";
  /** A rupee amount the creator named, if any. Already checked to appear in the text. */
  fee: number | null;
  /** For a named fee: firm = "I'll do it for 13k"; tentative = "can you do 13k?" / "my rate is 13k". */
  commitment: "firm" | "tentative" | "none";
  out_of_scope: { kind: OutOfScopeKind; quote: string }[];
  questions: QuestionTopic[];
  confidence: number;
  source: "ai" | "rules";
  note?: string;
};

export type EmailKind =
  | "offer"
  | "reminder"
  | "clarification"
  | "max_offer"
  | "confirm_request"
  | "confirmation"
  | "polite_no"
  | "answer"
  | "holding"
  | "escalation";

export type Effect =
  | { type: "email"; kind: EmailKind; to: "creator" | "manager"; data?: Record<string, unknown> }
  | { type: "suppress" };

export type Decision = {
  next: InvState;
  effects: Effect[];
  /** One plain sentence for the audit log and the dashboard. */
  why: string;
};

const close = (s: InvState, status: FinalStatus, reason: string, fee: number | null = null): InvState => ({
  ...s,
  phase: "closed",
  status,
  agreed_fee: status === "CONFIRMED" ? fee : null,
  closed_reason: reason,
});

const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

const ANSWERABLE: QuestionTopic[] = ["campaign", "product", "deliverables", "deadline", "fee"];

export const OOS_LABEL: Record<OutOfScopeKind, string> = {
  exclusivity: "exclusivity",
  usage_rights: "rights to reuse the content in ads",
  advance_payment: "advance or upfront payment",
  deadline_change: "a different posting deadline",
  deliverables_change: "a change to the deliverables",
  other_terms: "terms the brief doesn't cover",
};

/** What to do with a creator's reply. */
export function onReply(s: InvState, r: Reading): Decision {
  if (s.phase === "closed") {
    // Late reply: never reopen, never email. An opt-out still goes on the suppression list.
    return {
      next: s,
      effects: r.intent === "opt_out" ? [{ type: "suppress" }] : [],
      why: r.intent === "opt_out" ? "Late opt-out: added to the do-not-email list; invitation stays closed." : "Reply after the invitation was closed: logged, nothing sent.",
    };
  }
  const s0: InvState = { ...s, ever_replied: true };

  // 1. Opt-out beats everything. No goodbye email.
  if (r.intent === "opt_out")
    return { next: close(s0, "DECLINED", "Asked not to be emailed again"), effects: [{ type: "suppress" }], why: "Creator asked not to be emailed. Closed as declined; no further email of any kind." };

  // 2. Anything outside the brief goes to the manager, even if the fee was accepted.
  if (r.out_of_scope.length) {
    const what = [...new Set(r.out_of_scope.map((o) => OOS_LABEL[o.kind]))].join(" and ");
    const reason = `Creator asked for ${what}`;
    const next = { ...close(s0, "ESCALATED", reason), escalation_reason: reason };
    return {
      next,
      effects: [
        { type: "email", kind: "escalation", to: "manager", data: { reason, asks: r.out_of_scope, fee: r.fee, intent: r.intent } },
        { type: "email", kind: "holding", to: "creator", data: { what } },
      ],
      why: `${reason}. Not agreed, not refused: escalated to the Brand Manager; creator told the Brand Manager will reply.`,
    };
  }

  // 3. A clear no.
  if (r.intent === "decline") return { next: close(s0, "DECLINED", "Creator declined"), effects: [], why: "Creator said no." };

  // Low confidence is never acted on as a yes or a fee.
  const confident = r.confidence >= 0.6;

  // 4. A yes. With a different fee attached it is a counter at that fee.
  if (confident && r.intent === "accept" && (r.fee === null || r.fee === s0.current_offer))
    return confirm(s0, s0.current_offer, "Creator said yes to the fee on the table");
  if (confident && r.intent === "accept" && r.fee !== null) return counter(s0, r.fee, "firm");

  // 5. A counter-offer with a number.
  if (confident && r.intent === "counter" && r.fee !== null) return counter(s0, r.fee, r.commitment === "firm" ? "firm" : "tentative");

  // 6. A question we can answer from the invitation, at most twice.
  if (confident && r.intent === "question" && r.questions.length) {
    const unanswerable = r.questions.filter((q) => !ANSWERABLE.includes(q));
    if (unanswerable.length) {
      const reason = `Creator asked about ${unanswerable.map((q) => (q === "payment" ? "payment terms" : "something the brief doesn't cover")).join(" and ")}`;
      return {
        next: { ...close(s0, "ESCALATED", reason), escalation_reason: reason },
        effects: [
          { type: "email", kind: "escalation", to: "manager", data: { reason, asks: [], questions: unanswerable } },
          { type: "email", kind: "holding", to: "creator", data: { what: "your question" } },
        ],
        why: `${reason}; the desk has no data to answer it, so the Brand Manager decides.`,
      };
    }
    if (s0.questions_answered < LIMITS.questionsAnswered)
      return {
        next: { ...s0, phase: "waiting", last_ask: "answer", questions_answered: s0.questions_answered + 1 },
        effects: [{ type: "email", kind: "answer", to: "creator", data: { topics: r.questions } }],
        why: `Answered the creator's question (${r.questions.join(", ")}) from the invitation and repeated the ${rupees(s0.current_offer)} offer.`,
      };
  }

  // 7. Unclear (or "can you do better?" with no number, or a third question): one clarification, then no.
  if (!s0.clarification_used)
    return {
      next: { ...s0, phase: "waiting", last_ask: "clarification", clarification_used: true },
      effects: [{ type: "email", kind: "clarification", to: "creator", data: { askedForFee: r.intent === "counter" } }],
      why: "Reply wasn't clear. Asked once for a clear yes, no, or fee.",
    };
  return { next: close(s0, "DECLINED", "Still unclear after one clarification"), effects: [], why: "Still unclear after the one clarification: treated as a no." };
}

function confirm(s: InvState, fee: number, why: string): Decision {
  if (fee > s.max_fee) throw new Error("engine invariant: confirm above max"); // can't happen; guarded for safety
  return {
    next: close(s, "CONFIRMED", why, fee),
    effects: [{ type: "email", kind: "confirmation", to: "creator", data: { fee } }],
    why: `${why}: confirmed at ${rupees(fee)}.`,
  };
}

function counter(s: InvState, fee: number, commitment: "firm" | "tentative"): Decision {
  if (fee <= s.max_fee) {
    if (commitment === "firm") return confirm(s, fee, `Creator committed to ${rupees(fee)}, within the approved maximum`);
    return {
      next: { ...s, phase: "waiting", last_ask: "confirm_request", current_offer: fee },
      effects: [{ type: "email", kind: "confirm_request", to: "creator", data: { fee } }],
      why: `Creator floated ${rupees(fee)} (within the maximum) without committing. Agreed to the amount and asked for a clear yes.`,
    };
  }
  if (!s.max_offer_used)
    return {
      next: { ...s, phase: "waiting", last_ask: "max_offer", current_offer: s.max_fee, max_offer_used: true },
      effects: [{ type: "email", kind: "max_offer", to: "creator", data: { fee: s.max_fee, asked: fee } }],
      why: `Creator asked ${rupees(fee)}, above the approved maximum. Came back once with the maximum, ${rupees(s.max_fee)}.`,
    };
  return {
    next: close(s, "DECLINED", `Still above the maximum after the one counter-offer (asked ${rupees(fee)})`),
    effects: [{ type: "email", kind: "polite_no", to: "creator" }],
    why: `Creator still wants ${rupees(fee)} after the maximum was offered. Polite no.`,
  };
}

/** What the clock does to an invitation. `sinceLastSentMin` counts from when our last email was actually sent. */
export function onTimer(s: InvState, sinceLastSentMin: number): Decision | null {
  if (s.phase !== "waiting") return null;
  if (s.last_ask === "offer" && !s.reminder_sent) {
    if (sinceLastSentMin >= TIMING.reminderAfterMin)
      return {
        next: { ...s, last_ask: "reminder", reminder_sent: true },
        effects: [{ type: "email", kind: "reminder", to: "creator" }],
        why: `No reply ${TIMING.reminderAfterMin} min after the offer: sent the one reminder.`,
      };
    return null;
  }
  if (sinceLastSentMin >= TIMING.silenceCloseMin)
    return {
      next: close(s, "NO_RESPONSE", s.last_ask === "reminder" ? "No reply to the offer or the reminder" : `No reply to our ${askLabel(s.last_ask)}`),
      effects: [],
      why: `No reply ${TIMING.silenceCloseMin} min after our ${askLabel(s.last_ask)}: marked no response. Not contacted again.`,
    };
  return null;
}

/** Closing whatever is still open at the hard stop, by its real state. */
export function onHardStop(s: InvState, undelivered: boolean): Decision | null {
  if (s.phase === "closed") return null;
  if (s.phase === "queued" || undelivered) {
    const reason = "Our email to the creator could not be delivered before the deadline";
    return { next: { ...close(s, "ESCALATED", reason), escalation_reason: reason }, effects: [{ type: "email", kind: "escalation", to: "manager", data: { reason, asks: [] } }], why: `${reason}. Escalated so the Brand Manager can reach the creator another way.` };
  }
  return { next: close(s, "NO_RESPONSE", `Two-hour window ended while waiting on the creator (after our ${askLabel(s.last_ask)})`), effects: [], why: "Two-hour window ended with the creator yet to answer: no response." };
}

/** A bounce or a send that failed every retry. Never treated as creator silence. */
export function onDeliveryFailure(s: InvState, detail: string): Decision | null {
  if (s.phase === "closed") return null;
  const reason = `Email to the creator could not be delivered (${detail})`;
  return {
    next: { ...close(s, "ESCALATED", reason), escalation_reason: reason },
    effects: [{ type: "email", kind: "escalation", to: "manager", data: { reason, asks: [] } }],
    why: `${reason}. Escalated rather than counted as silence.`,
  };
}

function askLabel(a: Ask | null): string {
  switch (a) {
    case "offer": return "offer";
    case "reminder": return "reminder";
    case "clarification": return "clarification request";
    case "max_offer": return "maximum-fee offer";
    case "confirm_request": return "request to confirm";
    case "answer": return "answer";
    case "holding": return "holding reply";
    default: return "email";
  }
}

/** The summary line, exactly as the brief shows it. */
export function summaryLine(invite_id: string, status: FinalStatus, fee: number | null): string {
  return `${invite_id} | ${status} | ${status === "CONFIRMED" && fee !== null ? String(Math.round(fee)) : "-"}`;
}
