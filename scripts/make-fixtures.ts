import ExcelJS from "exceljs";
import fs from "node:fs";
import path from "node:path";

// Builds every test workbook in fixtures/. Run: npm run fixtures
// Emails use example.com (never delivered) except where a live test sets its own.

const OUT = path.resolve("fixtures");
fs.mkdirSync(OUT, { recursive: true });

type Sheet = { name: string; rows: unknown[][] };
const CREATOR_H = ["creator_id", "name", "email", "niche", "standard_fee", "max_fee"];
const INVITE_H = ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"];

async function book(file: string, sheets: Sheet[]) {
  const wb = new ExcelJS.Workbook();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name);
    for (const r of s.rows) ws.addRow(r);
  }
  await wb.xlsx.writeFile(path.join(OUT, file));
}

const C = (rows: unknown[][]) => ({ name: "Creators", rows: [CREATOR_H, ...rows] });
const I = (rows: unknown[][]) => ({ name: "Invitations", rows: [INVITE_H, ...rows] });

const riya = ["C001", "Riya Kapoor", "riya.kapoor@example.com", "Skincare", 10000, 14000];
const inv1 = ["INV-001", "C001", "Glow Serum Launch", "1 Reel and 2 Stories", "2026-12-15", "manager@example.com"];

const five = [
  riya,
  ["C002", "Arjun Mehta", "arjun.mehta@example.com", "Grooming", 8000, 11000],
  ["C003", "Sana Iqbal", "sana.iqbal@example.com", "Beauty", 12000, 15000],
  ["C004", "Kabir Rao", "kabir.rao@example.com", "Lifestyle", 6000, 6000],
  ["C005", "Meera Nair", "meera.nair@example.com", "Wellness", 15000, 20000],
];

async function main() {
  await book("valid-example.xlsx", [C([riya]), I([inv1])]);
  await book("valid-multi.xlsx", [
    C(five),
    I([
      inv1,
      ["INV-002", "C002", "Glow Serum Launch", "1 Reel", "2026-12-15", "manager@example.com"],
      ["INV-003", "C003", "Glow Serum Launch", "2 Stories", "2026-12-18", "manager@example.com"],
      ["INV-004", "C004", "Night Cream Drop", "1 Reel and 1 Story", "2026-12-20", "second.manager@example.com"],
      ["INV-005", "C005", "Night Cream Drop", "1 Reel", "2026-12-20", "second.manager@example.com"],
      ["INV-006", "C001", "Night Cream Drop", "1 Story", "2026-12-22", "second.manager@example.com"],
    ]),
  ]);
  // Real-world messiness that should still pass: header case/spaces, ₹ strings, Excel dates, extra columns, blank rows, sheet-name case.
  await book("valid-messy.xlsx", [
    { name: "creators", rows: [["Creator ID", "Name", "Email", "Niche", "Standard Fee", "Max Fee", "Notes"], ["C001", "Riya Kapoor", " Riya.Kapoor@Example.com ", "Skincare", "₹10,000", "14k", "vip"], [], ["C002", "Arjun", "arjun@example.com", "", 8000, 8000, ""]] },
    { name: "INVITATIONS", rows: [["Invite ID", "Creator ID", "Campaign", "Deliverables", "Post Deadline", "Manager Email"], ["inv-101", "c001", "Glow Serum Launch", "1 Reel", new Date(Date.UTC(2026, 11, 15)), "Manager@Example.com"], ["INV-102", "C002", "Glow Serum Launch", "1 Story", "15/12/2026", "manager@example.com"]] },
  ]);
  await book("past-deadline.xlsx", [C([riya]), I([["INV-001", "C001", "Old Campaign", "1 Reel", "2025-01-10", "manager@example.com"]])]);

  // ---- invalid
  await book("missing-creators-sheet.xlsx", [I([inv1])]);
  await book("missing-invitations-sheet.xlsx", [C([riya])]);
  await book("unknown-creator.xlsx", [C([riya]), I([inv1, ["INV-002", "C999", "Glow Serum Launch", "1 Reel", "2026-12-15", "manager@example.com"]])]);
  await book("creator-no-email.xlsx", [C([riya, ["C002", "Arjun Mehta", "", "Grooming", 8000, 11000]]), I([inv1, ["INV-002", "C002", "Glow Serum Launch", "1 Reel", "2026-12-15", "manager@example.com"]])]);
  await book("invite-no-manager.xlsx", [C([riya]), I([["INV-001", "C001", "Glow Serum Launch", "1 Reel", "2026-12-15", ""]])]);
  await book("bad-emails.xlsx", [C([["C001", "Riya", "riya-at-example", "Skincare", 10000, 14000]]), I([["INV-001", "C001", "Glow Serum Launch", "1 Reel", "2026-12-15", "manager.example.com"]])]);
  await book("bad-fees.xlsx", [C([["C001", "Riya", "riya@example.com", "Skincare", 15000, 12000], ["C002", "Arjun", "arjun@example.com", "Grooming", "ten thousand", 11000], ["C003", "Sana", "sana@example.com", "Beauty", -5, ""]]), I([inv1])]);
  await book("duplicate-ids.xlsx", [C([riya, riya]), I([inv1, inv1])]);
  await book("missing-column.xlsx", [{ name: "Creators", rows: [["creator_id", "name", "email", "niche", "standard_fee"], ["C001", "Riya", "riya@example.com", "Skincare", 10000]] }, I([inv1])]);
  await book("empty-invitations.xlsx", [C([riya]), I([])]);
  await book("bad-date.xlsx", [C([riya]), I([["INV-001", "C001", "Glow Serum Launch", "1 Reel", "next week sometime", "manager@example.com"]])]);
  fs.writeFileSync(path.join(OUT, "not-excel.xlsx"), "creator_id,name,email\nC001,Riya,riya@example.com\n");
  fs.writeFileSync(path.join(OUT, "empty-file.xlsx"), "");
  console.log("fixtures written to", OUT, fs.readdirSync(OUT).length, "files");
}
main();
