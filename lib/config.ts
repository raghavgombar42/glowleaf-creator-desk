// Every tunable number lives here. Timings can be shortened through env vars for an
// agreed accelerated test; the public page has no control over them.
const num = (v: string | undefined, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : d;
};

export const TIMING = {
  /** Minutes of silence after the first offer before the one reminder. */
  reminderAfterMin: num(process.env.REMINDER_AFTER_MIN, 30),
  /** Minutes of silence after any later email (reminder, clarification, counter…) before closing. */
  silenceCloseMin: num(process.env.SILENCE_CLOSE_MIN, 30),
  /** Minutes after upload when every open invitation is closed and the summary goes. */
  hardStopMin: num(process.env.HARD_STOP_MIN, 110),
};

export const LIMITS = {
  maxFileBytes: 2 * 1024 * 1024,
  maxInvitations: 50,
  maxCreators: 500,
  uploadsPerIpPerHour: num(process.env.UPLOADS_PER_IP_PER_HOUR, 120),
  emailsPerDay: num(process.env.EMAILS_PER_DAY, 400),
  sendAttempts: 3,
  questionsAnswered: 2,
  replyChars: 4000,
};

/**
 * Where a "stop emailing me" applies. "run" (default): every other invitation in the same upload,
 * so parallel test files that reuse one inbox don't silence each other. "global": every future upload too.
 */
export const suppressionScope = (): "run" | "global" => (process.env.SUPPRESSION_SCOPE === "global" ? "global" : "run");

export const MODEL = {
  id: process.env.MODEL_ID || "google/gemini-3.8-flash",
  minConfidence: 0.6,
  timeoutMs: 20_000,
};

export const BRAND = {
  deskName: "Glowleaf Creator Desk",
  brand: "Glowleaf",
};

export const STATUSES = ["CONFIRMED", "DECLINED", "NO_RESPONSE", "ESCALATED"] as const;
export type FinalStatus = (typeof STATUSES)[number];
