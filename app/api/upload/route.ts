import { createRun, rateLimited, recordUpload, rejectFile, sha256 } from "@/lib/desk";
import { LIMITS } from "@/lib/config";
import { ctx, ipHash, json } from "@/lib/server";
import { gmailConfigured } from "@/lib/gmail";
import { validateWorkbook } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/upload
 * multipart/form-data with the .xlsx in a field named "file" (any file field is accepted),
 * optional field "mode" = "live" (default) | "simulation".
 * A raw .xlsx body (Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet
 * or application/octet-stream) also works.
 */
export async function POST(req: Request) {
  let file: { name: string; buf: Buffer } | null = null;
  let mode: "live" | "simulation" = "live";
  const url = new URL(req.url);
  if (url.searchParams.get("mode") === "simulation") mode = "simulation";
  try {
    const type = req.headers.get("content-type") ?? "";
    if (type.includes("multipart/form-data")) {
      const form = await req.formData();
      if (form.get("mode") === "simulation") mode = "simulation";
      const named = form.get("file");
      const any = [...form.values()].find((v) => typeof v === "object");
      const f = (named && typeof named === "object" ? named : any) as File | undefined;
      if (f && typeof f === "object" && "arrayBuffer" in f) {
        if (f.size > LIMITS.maxFileBytes)
          return json({ ok: false, status: "rejected", message: `The file is larger than ${LIMITS.maxFileBytes / 1024 / 1024} MB. Nothing was sent to creators.`, errors: [{ message: "File too large." }] }, 413);
        file = { name: f.name || "upload.xlsx", buf: Buffer.from(await f.arrayBuffer()) };
      }
    } else if (type.includes("spreadsheetml") || type.includes("octet-stream")) {
      file = { name: url.searchParams.get("filename") || "upload.xlsx", buf: Buffer.from(await req.arrayBuffer()) };
    }
  } catch {
    return json({ ok: false, status: "rejected", message: 'The upload could not be read. Send the .xlsx as multipart/form-data in a field named "file". Nothing was sent to creators.', errors: [{ message: "Unreadable request." }] }, 400);
  }
  if (!file)
    return json({ ok: false, status: "rejected", message: 'No file was attached. Send the .xlsx as multipart/form-data in a field named "file". Nothing was sent to creators.', errors: [{ message: "No file." }] }, 400);

  const c = await ctx();
  const ip = ipHash(req);
  const hash = sha256(file.buf);
  try {
    if (await rateLimited(c.db, ip, c.now())) {
      await recordUpload(c.db, { ipHash: ip, fileName: file.name, fileHash: hash, mode, outcome: "rate_limited" });
      return json({ ok: false, status: "rate_limited", message: `Too many uploads from this address (limit ${LIMITS.uploadsPerIpPerHour} an hour). Try again later. Nothing was sent.` }, 429);
    }
    const v = await validateWorkbook(file.buf, file.name, c.now());
    if (!v.ok) {
      const notified = await rejectFile(c, v, file.name, hash, mode);
      await recordUpload(c.db, { ipHash: ip, fileName: file.name, fileHash: hash, mode, outcome: "rejected", errors: v.errors });
      return json(
        {
          ok: false,
          status: "rejected",
          message: `The file was not accepted: ${v.errors.length} problem${v.errors.length === 1 ? "" : "s"} found. Nothing was sent to any creator.`,
          errors: v.errors,
          warnings: v.warnings,
          // Addresses Gmail accepted the problem report for (accepted for sending, not proof of inbox delivery).
          manager_notified: mode === "live" ? notified.sent : [],
          ...(mode === "live" && notified.failed.length ? { manager_notify_failed: notified.failed } : {}),
        },
        422,
      );
    }
    if (mode === "live" && !gmailConfigured())
      return json({ ok: false, status: "unavailable", message: "Live email is not connected on this deployment. Use simulation mode, or connect Gmail. Nothing was sent." }, 503);

    const out = await createRun(c, v, file.name, hash, mode);
    if (out.kind === "duplicate") {
      await recordUpload(c.db, { ipHash: ip, fileName: file.name, fileHash: hash, mode, outcome: "duplicate", runId: out.runId });
      return json({ ok: true, status: "duplicate", run_id: out.runId, message: "This exact file is already being worked on. No new emails were sent.", dashboard_url: `/runs/${out.runId}`, status_url: `/api/runs/${out.runId}` }, 200);
    }
    if (out.kind !== "created") throw new Error("unexpected outcome");
    await recordUpload(c.db, { ipHash: ip, fileName: file.name, fileHash: hash, mode, outcome: "accepted", runId: out.runId });
    const invs = await c.db.q(`select invite_id, creator_name, status, phase, campaign from invitations where run_id = $1 order by seq`, [out.runId]);
    return json(
      {
        ok: true,
        status: "accepted",
        run_id: out.runId,
        mode,
        message: `${invs.length} invitation${invs.length === 1 ? "" : "s"} accepted. Offers are going out now; the Brand Manager gets one summary when every invitation is accounted for (within 2 hours).`,
        invitations: invs.map((i) => ({ invite_id: i.invite_id, creator: i.creator_name, campaign: i.campaign, status: i.status ?? (i.phase === "queued" ? "SENDING" : "OFFER_SENT") })),
        warnings: v.warnings,
        dashboard_url: `/runs/${out.runId}`,
        status_url: `/api/runs/${out.runId}`,
      },
      201,
    );
  } catch (e) {
    console.error("upload failed", e);
    return json({ ok: false, status: "error", message: "Something went wrong on our side while starting this campaign. Please try again in a minute." }, 500);
  }
}

export async function GET() {
  return json({
    endpoint: "POST /api/upload",
    accepts: 'multipart/form-data with the .xlsx in field "file"; optional field "mode" = live | simulation',
    template: "Sheets: Creators (creator_id, name, email, niche, standard_fee, max_fee) and Invitations (invite_id, creator_id, campaign, deliverables, post_deadline, manager_email)",
    responses: { 201: "accepted", 200: "duplicate of a file already running", 422: "rejected with errors (nothing sent)", 400: "no file", 413: "file too large", 429: "rate limited", 503: "live email not connected" },
  });
}
