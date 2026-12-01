// End-to-end test of the LIVE deployment, using only the desk's own mailbox.
// Creators are +aliases of the desk address, so offers land back in the desk inbox (harmless).
// Creator replies are placed into the desk inbox with the Gmail API (messages.insert), threaded
// to our offer with In-Reply-To/References, exactly as a mail client would. Then the real
// production clock, AI reader and Gmail sending do the rest. Prints no secrets.
//
//   npx tsx --env-file=.env.local scripts/live-selftest.ts start            upload + first replies
//   npx tsx --env-file=.env.local scripts/live-selftest.ts round2 <runId>   T2 accepts the max
//   npx tsx --env-file=.env.local scripts/live-selftest.ts status <runId>   statuses + mailbox check
import ExcelJS from "exceljs";

const APP = process.env.APP_URL || "https://glowleaf-creator-desk-silk.vercel.app";
const DESK = (process.env.DESK_EMAIL ?? "").trim().toLowerCase();
const [user, domain] = DESK.split("@");
const alias = (tag: string) => `${user}+${tag}@${domain}`;
const STAMP = new Date().toISOString().slice(5, 16).replace(/[-:T]/g, "");

async function token(): Promise<string> {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!.trim(), client_secret: process.env.GOOGLE_CLIENT_SECRET!.trim(), refresh_token: process.env.GOOGLE_REFRESH_TOKEN!.trim(), grant_type: "refresh_token" }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`token: ${j.error}`);
  return j.access_token;
}
async function gmail(path: string, init: RequestInit = {}) {
  const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, { ...init, headers: { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`gmail ${path}: ${JSON.stringify(j).slice(0, 200)}`);
  return j;
}
const hdr = (m: any, n: string) => (m.payload?.headers ?? []).find((h: any) => h.name.toLowerCase() === n.toLowerCase())?.value ?? null;

const CREATORS = [
  { id: "C1", invite: "INV-T1", name: "Test Riya", tag: "t1", std: 10000, max: 14000 },
  { id: "C2", invite: "INV-T2", name: "Test Arjun", tag: "t2", std: 12000, max: 16000 },
  { id: "C3", invite: "INV-T3", name: "Test Meera", tag: "t3", std: 8000, max: 11000 },
  { id: "C4", invite: "INV-T4", name: "Test Kabir", tag: "t4", std: 9000, max: 12000 },
  { id: "C5", invite: "INV-T5", name: "Test Zoya", tag: "t5", std: 15000, max: 20000 },
];
const FIRST_REPLIES: Record<string, string> = {
  "INV-T1": "Yes, happy to do it! Count me in.",
  "INV-T2": "I charge 25k for this. I have 300k followers and other brands pay more.",
  "INV-T3": "Sounds good, but I'd need this to be non-exclusive and you can't use my reel in paid ads.",
  "INV-T4": "Please stop emailing me. Not interested.",
};

async function workbook(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const c = wb.addWorksheet("Creators");
  c.addRow(["creator_id", "name", "email", "niche", "standard_fee", "max_fee"]);
  for (const x of CREATORS) c.addRow([x.id, x.name, alias(x.tag), "Skincare", x.std, x.max]);
  const i = wb.addWorksheet("Invitations");
  i.addRow(["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"]);
  for (const x of CREATORS) i.addRow([x.invite, x.id, `Live self-test ${STAMP}`, "1 Reel and 2 Stories", "2026-12-20", alias("manager")]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** The offer (or latest desk email) to this alias, from the desk mailbox. */
async function lastDeskEmailTo(to: string, invite: string) {
  const q = encodeURIComponent(`to:${to} subject:"${invite}" newer_than:1d`);
  const list = await gmail(`messages?q=${q}&maxResults=10`);
  const ids: string[] = (list.messages ?? []).map((m: any) => m.id);
  const full = await Promise.all(ids.map((id) => gmail(`messages/${id}?format=metadata&metadataHeaders=Message-ID&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=References`)));
  const mine = full.filter((m) => String(hdr(m, "From")).toLowerCase().includes(DESK)).sort((a, b) => Number(b.internalDate) - Number(a.internalDate));
  return mine[0] ?? null;
}

async function insertReply(from: string, invite: string, text: string) {
  const ours = await lastDeskEmailTo(from, invite);
  if (!ours) throw new Error(`no desk email to ${from} for ${invite} yet`);
  const mid = hdr(ours, "Message-ID");
  const refs = [hdr(ours, "References"), mid].filter(Boolean).join(" ");
  const raw = [
    `From: ${from}`,
    `To: ${DESK}`,
    `Subject: Re: ${hdr(ours, "Subject")}`,
    `In-Reply-To: ${mid}`,
    `References: ${refs}`,
    `Message-ID: <selftest-${Date.now()}-${Math.random().toString(36).slice(2)}@glowleaf.test>`,
    `Date: ${new Date().toUTCString()}`,
    `Content-Type: text/plain; charset=UTF-8`,
    ``,
    text,
  ].join("\r\n");
  const b64 = Buffer.from(raw).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  await gmail(`messages?internalDateSource=dateHeader`, { method: "POST", body: JSON.stringify({ raw: b64, threadId: ours.threadId, labelIds: ["INBOX", "UNREAD"] }) });
  console.log(`  ↳ ${invite} reply placed in the desk inbox (thread ${ours.threadId.slice(-6)}): "${text}"`);
}

async function status(runId: string) {
  const d = await (await fetch(`${APP}/api/runs/${runId}`, { cache: "no-store" })).json();
  console.log(`Run ${runId.slice(0, 8)} · ${d.run.status} · ${d.run.total - (d.run.counts.OPEN ?? 0)}/${d.run.total} accounted for`);
  for (const i of d.invitations) console.log(`  ${i.invite_id} ${String(i.status ?? i.stage).padEnd(22)} fee ${i.agreed_fee ?? "-"} ${i.reason ?? ""}`);
  console.log("  summary lines:", JSON.stringify(d.summary_lines));
  const out = d.messages.filter((m: any) => m.direction === "out");
  for (const m of out) console.log(`  OUT ${String(m.status).padEnd(9)} ${m.subject}  →  ${m.audience}`);
  const ins = d.messages.filter((m: any) => m.direction === "in");
  console.log(`  replies received: ${ins.length}`);
  return d;
}

async function main() {
  const [cmd, runId] = process.argv.slice(2);
  if (!DESK) throw new Error("DESK_EMAIL missing");
  if (cmd === "start") {
    const fd = new FormData();
    fd.append("file", new Blob([new Uint8Array(await workbook())]), `live-selftest-${STAMP}.xlsx`);
    fd.append("mode", "live");
    const r = await fetch(`${APP}/api/upload`, { method: "POST", body: fd });
    const j = await r.json();
    console.log(`Upload → HTTP ${r.status} ${j.status}: ${j.message}`);
    if (!j.run_id) return;
    console.log(`RUN_ID=${j.run_id}`);
    await new Promise((res) => setTimeout(res, 8000));
    for (const [inv, text] of Object.entries(FIRST_REPLIES)) {
      const c = CREATORS.find((x) => x.invite === inv)!;
      await insertReply(alias(c.tag), inv, text);
    }
    console.log("INV-T5 gets no reply (reminder at 30 min, no response at 60 min).");
  } else if (cmd === "round2") {
    await insertReply(alias("t2"), "INV-T2", "Okay, that works. Let's do it.");
  } else if (cmd === "status") {
    await status(runId);
    const q = encodeURIComponent(`to:${alias("manager")} newer_than:1d`);
    const list = await gmail(`messages?q=${q}&maxResults=20`);
    const subs = await Promise.all((list.messages ?? []).map(async (m: any) => hdr(await gmail(`messages/${m.id}?format=metadata&metadataHeaders=Subject`), "Subject")));
    console.log("  Brand Manager inbox (desk+manager):", JSON.stringify(subs));
  }
}
main().catch((e) => { console.error("ERROR", e.message); process.exit(1); });
