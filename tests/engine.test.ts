import { describe, expect, it } from "vitest";
import { onDeliveryFailure, onHardStop, onReply, onTimer, summaryLine, type InvState, type Reading } from "@/lib/engine";

const base: InvState = {
  invite_id: "INV-001", creator_name: "Riya Kapoor", creator_email: "riya@example.com", campaign: "Glow Serum Launch",
  deliverables: "1 Reel and 2 Stories", post_deadline: "2026-12-15", manager_email: "manager@example.com",
  standard_fee: 10000, max_fee: 14000, phase: "waiting", last_ask: "offer", current_offer: 10000,
  max_offer_used: false, clarification_used: false, reminder_sent: false, questions_answered: 0, ever_replied: false,
  status: null, agreed_fee: null, closed_reason: null, escalation_reason: null,
};
const R = (p: Partial<Reading>): Reading => ({ intent: "unclear", fee: null, commitment: "none", out_of_scope: [], questions: [], confidence: 0.9, source: "ai", ...p });
const kinds = (d: ReturnType<typeof onReply>) => d.effects.map((e) => (e.type === "email" ? `${e.to}:${e.kind}` : e.type));

describe("fees", () => {
  it("E1 yes to the standard fee → CONFIRMED at standard", () => {
    const d = onReply(base, R({ intent: "accept" }));
    expect(d.next).toMatchObject({ status: "CONFIRMED", agreed_fee: 10000, phase: "closed" });
    expect(kinds(d)).toEqual(["creator:confirmation"]);
  });
  it("E2 firm counter within max (\"I'll do it for 13k\") → CONFIRMED at 13000", () => {
    const d = onReply(base, R({ intent: "counter", fee: 13000, commitment: "firm" }));
    expect(d.next).toMatchObject({ status: "CONFIRMED", agreed_fee: 13000 });
  });
  it("E3 tentative counter within max (\"Can you do 13k?\") → agree and ask to confirm, no deal yet", () => {
    const d = onReply(base, R({ intent: "counter", fee: 13000, commitment: "tentative" }));
    expect(d.next).toMatchObject({ status: null, phase: "waiting", last_ask: "confirm_request", current_offer: 13000 });
    expect(kinds(d)).toEqual(["creator:confirm_request"]);
    const d2 = onReply(d.next, R({ intent: "accept" }));
    expect(d2.next).toMatchObject({ status: "CONFIRMED", agreed_fee: 13000 });
  });
  it("E4 exactly the max, firm → CONFIRMED at max", () => {
    expect(onReply(base, R({ intent: "counter", fee: 14000, commitment: "firm" })).next).toMatchObject({ status: "CONFIRMED", agreed_fee: 14000 });
  });
  it("E5 above max → one counter at the max, never above", () => {
    const d = onReply(base, R({ intent: "counter", fee: 20000, commitment: "firm" }));
    expect(d.next).toMatchObject({ phase: "waiting", last_ask: "max_offer", current_offer: 14000, max_offer_used: true, status: null });
    expect(kinds(d)).toEqual(["creator:max_offer"]);
  });
  it("E6 accepts the max after the counter → CONFIRMED at max", () => {
    const d = onReply(onReply(base, R({ intent: "counter", fee: 20000 })).next, R({ intent: "accept" }));
    expect(d.next).toMatchObject({ status: "CONFIRMED", agreed_fee: 14000 });
  });
  it("E7 still above max after the counter (audience / other offers) → polite no, DECLINED", () => {
    const d = onReply(onReply(base, R({ intent: "counter", fee: 20000 })).next, R({ intent: "counter", fee: 18000, commitment: "firm" }));
    expect(d.next).toMatchObject({ status: "DECLINED", agreed_fee: null });
    expect(kinds(d)).toEqual(["creator:polite_no"]);
  });
  it("E8 'yes, for 13k' (accept with a different fee) is treated as a firm counter", () => {
    expect(onReply(base, R({ intent: "accept", fee: 13000 })).next).toMatchObject({ status: "CONFIRMED", agreed_fee: 13000 });
  });
  it("E9 accept with a fee above max is never confirmed", () => {
    const d = onReply(base, R({ intent: "accept", fee: 50000 }));
    expect(d.next.status).toBeNull();
    expect(d.next.current_offer).toBe(14000);
  });
  it("E10 low confidence yes is not a deal → clarification", () => {
    const d = onReply(base, R({ intent: "accept", confidence: 0.4 }));
    expect(d.next.status).toBeNull();
    expect(kinds(d)).toEqual(["creator:clarification"]);
  });
  it("E11 'can you do better?' with no number → one clarification asking for the fee", () => {
    const d = onReply(base, R({ intent: "counter", fee: null }));
    expect(kinds(d)).toEqual(["creator:clarification"]);
    expect(d.effects[0]).toMatchObject({ data: { askedForFee: true } });
  });
  it("E12 when standard = max, an ask above it gets one 'this is our best' then a no", () => {
    const flat = { ...base, standard_fee: 6000, max_fee: 6000, current_offer: 6000 };
    const d1 = onReply(flat, R({ intent: "counter", fee: 8000 }));
    expect(d1.next).toMatchObject({ last_ask: "max_offer", current_offer: 6000 });
    expect(onReply(d1.next, R({ intent: "counter", fee: 7000 })).next.status).toBe("DECLINED");
  });
});

describe("outside the brief", () => {
  it("E13 exclusivity → ESCALATED, manager email + neutral holding reply", () => {
    const d = onReply(base, R({ intent: "question", out_of_scope: [{ kind: "exclusivity", quote: "Is this exclusive?" }] }));
    expect(d.next).toMatchObject({ status: "ESCALATED", phase: "closed" });
    expect(kinds(d)).toEqual(["manager:escalation", "creator:holding"]);
  });
  it("E14 yes + usage rights → ESCALATED, NOT confirmed", () => {
    const d = onReply(base, R({ intent: "accept", out_of_scope: [{ kind: "usage_rights", quote: "if you want to run it as an ad that's extra" }] }));
    expect(d.next.status).toBe("ESCALATED");
    expect(d.next.agreed_fee).toBeNull();
  });
  it("E15 advance payment / deadline change → ESCALATED", () => {
    expect(onReply(base, R({ intent: "counter", fee: 12000, out_of_scope: [{ kind: "advance_payment", quote: "50% upfront" }] })).next.status).toBe("ESCALATED");
    expect(onReply(base, R({ intent: "accept", out_of_scope: [{ kind: "deadline_change", quote: "can I post on the 20th" }] })).next.status).toBe("ESCALATED");
  });
  it("E16 question about payment terms (no data) → ESCALATED", () => {
    expect(onReply(base, R({ intent: "question", questions: ["payment"] })).next.status).toBe("ESCALATED");
  });
});

describe("questions, unclear, decline, opt-out", () => {
  it("E17 answerable question → answer + offer restated; third question → clarification; then no", () => {
    const q = R({ intent: "question", questions: ["deadline"] });
    const d1 = onReply(base, q);
    expect(kinds(d1)).toEqual(["creator:answer"]);
    const d2 = onReply(d1.next, q);
    expect(kinds(d2)).toEqual(["creator:answer"]);
    const d3 = onReply(d2.next, q);
    expect(kinds(d3)).toEqual(["creator:clarification"]);
    expect(onReply(d3.next, q).next.status).toBe("DECLINED");
  });
  it("E18 unclear → one clarification → still unclear → DECLINED", () => {
    const d1 = onReply(base, R({ intent: "unclear" }));
    expect(kinds(d1)).toEqual(["creator:clarification"]);
    const d2 = onReply(d1.next, R({ intent: "unclear" }));
    expect(d2.next).toMatchObject({ status: "DECLINED" });
    expect(d2.effects).toEqual([]);
  });
  it("E19 unclear, then a clear yes after the clarification → CONFIRMED", () => {
    expect(onReply(onReply(base, R({ intent: "unclear" })).next, R({ intent: "accept" })).next.status).toBe("CONFIRMED");
  });
  it("E20 decline → DECLINED, no email", () => {
    const d = onReply(base, R({ intent: "decline" }));
    expect(d.next.status).toBe("DECLINED");
    expect(d.effects).toEqual([]);
  });
  it("E21 opt-out beats everything (even a yes with exclusivity) → DECLINED, suppress, no email at all", () => {
    const d = onReply(base, R({ intent: "opt_out", out_of_scope: [{ kind: "exclusivity", quote: "x" }] }));
    expect(d.next.status).toBe("DECLINED");
    expect(kinds(d)).toEqual(["suppress"]);
  });
  it("E22 late reply on a closed invitation: nothing sent; a late opt-out still suppresses", () => {
    const closed = { ...base, phase: "closed" as const, status: "NO_RESPONSE" as const };
    expect(onReply(closed, R({ intent: "accept" })).effects).toEqual([]);
    expect(onReply(closed, R({ intent: "accept" })).next.status).toBe("NO_RESPONSE");
    expect(kinds(onReply(closed, R({ intent: "opt_out" })))).toEqual(["suppress"]);
  });
});

describe("clock", () => {
  it("E23 offer + 29 min → nothing; 30 min → one reminder", () => {
    expect(onTimer(base, 29)).toBeNull();
    const d = onTimer(base, 30)!;
    expect(d.next).toMatchObject({ last_ask: "reminder", reminder_sent: true });
    expect(kinds(d as never)).toEqual(["creator:reminder"]);
  });
  it("E24 reminder + 30 min silence → NO_RESPONSE, no email", () => {
    const d = onTimer({ ...base, last_ask: "reminder", reminder_sent: true }, 30)!;
    expect(d.next.status).toBe("NO_RESPONSE");
    expect(d.effects).toEqual([]);
  });
  it("E25 silence after a max-offer → NO_RESPONSE (no second reminder)", () => {
    const d = onTimer({ ...base, last_ask: "max_offer", reminder_sent: false, current_offer: 14000, max_offer_used: true }, 30)!;
    expect(d.next.status).toBe("NO_RESPONSE");
  });
  it("E26 hard stop closes by real state: waiting → NO_RESPONSE; never sent → ESCALATED", () => {
    expect(onHardStop(base, false)!.next.status).toBe("NO_RESPONSE");
    expect(onHardStop({ ...base, phase: "queued" }, false)!.next.status).toBe("ESCALATED");
    expect(onHardStop({ ...base, phase: "closed", status: "CONFIRMED" }, false)).toBeNull();
  });
  it("E27 delivery failure → ESCALATED (not silence)", () => {
    expect(onDeliveryFailure(base, "bounced")!.next.status).toBe("ESCALATED");
  });
});

describe("summary line", () => {
  it("E28 exact format", () => {
    expect(summaryLine("INV-001", "CONFIRMED", 12000)).toBe("INV-001 | CONFIRMED | 12000");
    expect(summaryLine("INV-002", "DECLINED", null)).toBe("INV-002 | DECLINED | -");
    expect(summaryLine("INV-003", "NO_RESPONSE", null)).toBe("INV-003 | NO_RESPONSE | -");
    expect(summaryLine("INV-004", "ESCALATED", 9000)).toBe("INV-004 | ESCALATED | -");
  });
});

describe("invariant: never above max, whatever the reading says", () => {
  it("E29 1,000 random readings never produce a deal above max_fee", () => {
    let s = 7;
    const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647);
    const intents = ["accept", "counter", "decline", "question", "unclear"] as const;
    for (let i = 0; i < 1000; i++) {
      let st: InvState = { ...base };
      for (let k = 0; k < 6 && st.phase !== "closed"; k++) {
        const fee = rnd() < 0.7 ? Math.round(rnd() * 40000) : null;
        st = onReply(st, R({ intent: intents[Math.floor(rnd() * intents.length)], fee, commitment: rnd() < 0.5 ? "firm" : "tentative", confidence: rnd() })).next;
        expect(st.current_offer).toBeLessThanOrEqual(st.max_fee);
        if (st.status === "CONFIRMED") expect(st.agreed_fee!).toBeLessThanOrEqual(14000);
      }
    }
  });
});
