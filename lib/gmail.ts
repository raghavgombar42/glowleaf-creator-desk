import { BRAND } from "./config";

// Gmail API over plain fetch: send in a thread, list new inbox mail, read one message.
// Scope: gmail.modify (send + read + mark read). The desk mailbox is the only one used.

export const gmailConfigured = () => !(process.env.NODE_ENV === "development" && process.env.USE_REAL_SERVICES !== "1") && !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REFRESH_TOKEN && process.env.DESK_EMAIL);
export const deskEmail = () => (process.env.DESK_EMAIL ?? "").trim().toLowerCase();

let cached: { token: string; until: number } | null = null;

export async function accessToken(): Promise<string> {
  if (cached && cached.until > Date.now() + 60_000) return cached.token;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!.trim(),
      client_secret: process.env.GOOGLE_CLIENT_SECRET!.trim(),
      refresh_token: process.env.GOOGLE_REFRESH_TOKEN!.trim(),
      grant_type: "refresh_token",
    }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error === "invalid_grant" ? "Gmail token expired or revoked (invalid_grant)" : `Gmail sign-in failed (${j.error ?? res.status})`);
  cached = { token: j.access_token, until: Date.now() + (Number(j.expires_in) || 3000) * 1000 };
  return cached.token;
}

async function api(path: string, init: RequestInit = {}): Promise<any> {
  const token = await accessToken();
  const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, {
    ...init,
    signal: AbortSignal.timeout(15_000),
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`Gmail ${res.status}: ${j?.error?.message ?? "error"}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return j;
}

const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim();
const encodeHeader = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`);

export function buildRaw(m: { to: string; subject: string; body: string; inReplyTo?: string | null; references?: string | null }): string {
  const lines = [
    `From: ${encodeHeader(BRAND.deskName)} <${deskEmail()}>`,
    `To: ${oneLine(m.to)}`,
    `Subject: ${encodeHeader(oneLine(m.subject))}`,
    ...(m.inReplyTo ? [`In-Reply-To: ${oneLine(m.inReplyTo)}`, `References: ${oneLine(m.references || m.inReplyTo)}`] : []),
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: 8bit",
    "",
    m.body.replace(/\r?\n/g, "\r\n"),
  ];
  return Buffer.from(lines.join("\r\n"), "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function gmailSend(m: { to: string; subject: string; body: string; threadId?: string | null; inReplyTo?: string | null }): Promise<{ id: string; threadId: string; rfcId: string | null }> {
  const raw = buildRaw(m);
  const sent = await api("messages/send", { method: "POST", body: JSON.stringify({ raw, ...(m.threadId ? { threadId: m.threadId } : {}) }) });
  let rfcId: string | null = null;
  try {
    const meta = await api(`messages/${sent.id}?format=metadata&metadataHeaders=Message-ID`);
    rfcId = header(meta, "Message-ID");
  } catch {
    /* threading still works on threadId */
  }
  return { id: sent.id, threadId: sent.threadId, rfcId };
}

/** IDs of recent inbox messages not sent by the desk itself. */
export async function listInbox(max = 50): Promise<{ id: string; threadId: string }[]> {
  // The desk's own messages are dropped in code (exact address), not by the search, so a reply
  // from an alias of the desk address (used in self-tests) is still read.
  const q = encodeURIComponent(`in:inbox newer_than:2d`);
  const j = await api(`messages?q=${q}&maxResults=${max}`);
  return (j.messages ?? []) as { id: string; threadId: string }[];
}

export type MailIn = { id: string; threadId: string; from: string; fromEmail: string; subject: string; rfcId: string | null; date: number; text: string; auto?: boolean; refs?: string[] };

export async function getMessage(id: string): Promise<MailIn> {
  const m = await api(`messages/${id}?format=full`);
  const from = header(m, "From") ?? "";
  return {
    id: m.id,
    threadId: m.threadId,
    from,
    fromEmail: emailOf(from),
    subject: header(m, "Subject") ?? "",
    rfcId: header(m, "Message-ID"),
    date: Number(m.internalDate) || Date.now(),
    text: bodyText(m.payload),
    // Message-IDs this email answers: lets a reply be traced to our exact email even outside the thread.
    refs: `${header(m, "In-Reply-To") ?? ""} ${header(m, "References") ?? ""}`.match(/<[^<>\s]+>/g) ?? [],
    // RFC 3834 and the common vendor headers that mark machine-sent replies (out-of-office etc.).
    auto:
      /^auto-(replied|generated|notified)/i.test(header(m, "Auto-Submitted") ?? "") ||
      !!header(m, "X-Autoreply") || !!header(m, "X-Autorespond") ||
      /auto_reply|auto-reply/i.test(header(m, "Precedence") ?? ""),
  };
}

/** An automatic reply (out of office, vacation responder). It is not the creator's answer. */
export const isAutoReply = (m: Pick<MailIn, "subject" | "auto">) =>
  !!m.auto || /^\s*(automatic reply|auto(matic)?[- ]?reply|auto[- ]?response|out of (the )?office|ooo\b|away:|on leave|vacation reply)/i.test(m.subject);

export async function markRead(id: string) {
  try {
    await api(`messages/${id}/modify`, { method: "POST", body: JSON.stringify({ removeLabelIds: ["UNREAD"] }) });
  } catch {
    /* cosmetic */
  }
}

function header(m: any, name: string): string | null {
  const h = (m?.payload?.headers ?? []).find((x: any) => String(x.name).toLowerCase() === name.toLowerCase());
  return h ? String(h.value) : null;
}

export function emailOf(from: string): string {
  const m = from.match(/<([^>]+)>/);
  return (m ? m[1] : from).trim().toLowerCase();
}

function decode(data: string): string {
  return Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
}

function bodyText(p: any): string {
  if (!p) return "";
  const plain = findPart(p, "text/plain");
  if (plain) return decode(plain);
  const html = findPart(p, "text/html");
  if (html)
    return decode(html)
      .replace(/<(br|\/p|\/div)[^>]*>/gi, "\n")
      .replace(/<blockquote[\s\S]*?<\/blockquote>/gi, "")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"');
  return "";
}

function findPart(p: any, mime: string): string | null {
  if (p.mimeType === mime && p.body?.data) return p.body.data;
  for (const c of p.parts ?? []) {
    const f = findPart(c, mime);
    if (f) return f;
  }
  return null;
}

/** A Gmail bounce ("Delivery Status Notification", mailer-daemon) for one of our messages. */
export const isBounce = (m: Pick<MailIn, "fromEmail" | "subject">) =>
  /^(mailer-daemon|postmaster)@/i.test(m.fromEmail) || /delivery status notification|undeliverable|delivery (has )?failed|address not found/i.test(m.subject);

/**
 * One mailbox = one sender identity, for checking who replied. "+tag" addresses deliver to the
 * base mailbox on Gmail, Google Workspace (e.g. Mesa IDs) and Outlook, and replies come back from
 * the base address, so the tag is ignored everywhere; gmail.com also ignores dots.
 * (The do-not-email list uses the exact address, not this.)
 */
export function normEmail(e: string): string {
  const [local, domain] = e.trim().toLowerCase().split("@");
  if (!domain) return e.trim().toLowerCase();
  const base = local.split("+")[0];
  if (domain === "gmail.com" || domain === "googlemail.com") return `${base.replace(/\./g, "")}@gmail.com`;
  return `${base}@${domain}`;
}
