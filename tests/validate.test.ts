import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { validateWorkbook } from "@/lib/validate";

const fx = (f: string) => fs.readFileSync(path.join(__dirname, "..", "fixtures", f));
const today = new Date("2026-11-29T00:00:00Z");
const v = (f: string) => validateWorkbook(fx(f), f, today);
const msgs = (r: Awaited<ReturnType<typeof v>>) => r.errors.map((e) => e.message).join(" | ");

describe("valid workbooks", () => {
  it("V1 the official template passes, unchanged", async () => {
    const r = await v("official-template.xlsx");
    expect(r.ok).toBe(true);
    expect(r.invitations).toEqual([{ invite_id: "INV-001", creator_id: "C001", campaign: "Glow Serum Launch", deliverables: "1 Reel and 2 Stories", post_deadline: "2026-12-15", manager_email: "manager@example.com" }]);
    expect(r.creators[0]).toMatchObject({ email: "riya.kapoor@example.com", standard_fee: 10000, max_fee: 14000 });
  });
  it("V2 several creators, two managers, a creator invited twice (warning only)", async () => {
    const r = await v("valid-multi.xlsx");
    expect(r.ok).toBe(true);
    expect(r.invitations).toHaveLength(6);
    expect(r.warnings.some((w) => /C001 is invited 2 times/.test(w.message))).toBe(true);
  });
  it("V3 messy but meaningful: header case, ₹ strings, 14k, Excel dates, dd/mm/yyyy, blank rows, extra columns", async () => {
    const r = await v("valid-messy.xlsx");
    expect(msgs(r)).toBe("");
    expect(r.ok).toBe(true);
    expect(r.creators[0]).toMatchObject({ email: "riya.kapoor@example.com", standard_fee: 10000, max_fee: 14000 });
    expect(r.invitations.map((i) => [i.invite_id, i.post_deadline, i.manager_email])).toEqual([
      ["INV-101", "2026-12-15", "manager@example.com"],
      ["INV-102", "2026-12-15", "manager@example.com"],
    ]);
  });
  it("V5 grader-style headers ('Email IDs', 'Max Price (₹)', 'Manager Email ID') and sheet-name case still read", async () => {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    const c = wb.addWorksheet("creators");
    c.addRow(["Creator ID", "Name", "Email IDs", "Niche", "Standard Fee (₹)", "Max Price (₹)"]);
    c.addRow(["C001", "Riya Kapoor", "riya@mesa.test", "Skincare", 10000, 14000]);
    const i = wb.addWorksheet("INVITATIONS");
    i.addRow(["Invite ID", "Creator ID", "Campaign", "Deliverables", "Post Deadline", "Manager Email ID"]);
    i.addRow(["INV-001", "C001", "Glow Serum Launch", "1 Reel", "2026-12-15", "boss@mesa.test"]);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const r = await validateWorkbook(buf, "grader.xlsx", today);
    expect(msgs(r)).toBe("");
    expect(r.creators[0]).toMatchObject({ email: "riya@mesa.test", standard_fee: 10000, max_fee: 14000 });
    expect(r.invitations[0].manager_email).toBe("boss@mesa.test");
  });
  it("V4 a past posting deadline is a warning, not a rejection", async () => {
    const r = await v("past-deadline.xlsx");
    expect(r.ok).toBe(true);
    expect(r.warnings[0].message).toMatch(/in the past/);
  });
});

describe("invalid workbooks: rejected whole, with sheet/row/field", () => {
  const cases: [string, RegExp][] = [
    ["missing-creators-sheet.xlsx", /sheet "Creators" is missing/],
    ["missing-invitations-sheet.xlsx", /sheet "Invitations" is missing/],
    ["unknown-creator.xlsx", /creator C999, who is not on the Creators sheet/],
    ["creator-no-email.xlsx", /creator C002 has no email/],
    ["invite-no-manager.xlsx", /has no manager email/],
    ["bad-emails.xlsx", /invalid email "riya-at-example"/],
    ["bad-fees.xlsx", /max_fee \(12000\) is lower than standard_fee \(15000\)/],
    ["duplicate-ids.xlsx", /appears more than once/],
    ["missing-column.xlsx", /Column "max_fee" is missing/],
    ["empty-invitations.xlsx", /has no invitations/],
    ["bad-date.xlsx", /is not a date/],
    ["not-excel.xlsx", /not an Excel \.xlsx file/],
    ["empty-file.xlsx", /file is empty/],
  ];
  for (const [file, re] of cases)
    it(`X ${file}`, async () => {
      const r = await v(file);
      expect(r.ok).toBe(false);
      expect(r.invitations).toEqual([]); // nothing can be sent
      expect(msgs(r)).toMatch(re);
    });

  it("X bad-fees reports every problem, not just the first", async () => {
    const r = await v("bad-fees.xlsx");
    expect(r.errors.length).toBeGreaterThanOrEqual(3);
    expect(r.errors.every((e) => e.sheet === "Creators" && typeof e.row === "number" && e.field)).toBe(true);
  });
  it("X manager emails are still collected so the manager can be told", async () => {
    const r = await v("unknown-creator.xlsx");
    expect(r.managerEmails).toEqual(["manager@example.com"]);
  });
});

describe("dates without a year (1 Dec)", () => {
  it("V6 '15 Dec' means the next 15 December, never 2001", async () => {
    const { parseDate } = await import("@/lib/validate");
    const d = parseDate("15 Dec");
    expect(d).toMatch(/^20(2[6-9]|3\d)-12-15$/);
  });
});
