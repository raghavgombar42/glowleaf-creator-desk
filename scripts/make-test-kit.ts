// Builds hand-test workbooks whose creators are +aliases of one real inbox, so a person can play
// every creator and the Brand Manager from a single mailbox.
//   npx tsx scripts/make-test-kit.ts you@domain.com <outDir>
import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";

const [base, outDir = "test-kit"] = process.argv.slice(2);
if (!base || !base.includes("@")) throw new Error("usage: make-test-kit.ts you@domain.com <outDir>");
const [u, d] = base.split("@");
const a = (tag: string) => `${u}+${tag}@${d}`;

type C = [id: string, name: string, tag: string, niche: string, std: number, max: number];
type I = [invite: string, creator: string, campaign: string, deliverables: string, deadline: string, manager: string];

async function book(file: string, creators: C[], invites: I[], opts: { dropSheet?: "Invitations" } = {}) {
  const wb = new ExcelJS.Workbook();
  const c = wb.addWorksheet("Creators");
  c.addRow(["creator_id", "name", "email", "niche", "standard_fee", "max_fee"]);
  for (const [id, name, tag, niche, std, max] of creators) c.addRow([id, name, tag ? a(tag) : "", niche, std, max]);
  if (opts.dropSheet !== "Invitations") {
    const i = wb.addWorksheet("Invitations");
    i.addRow(["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"]);
    for (const row of invites) i.addRow(row);
  }
  for (const ws of wb.worksheets) ws.columns.forEach((col) => (col.width = 26));
  fs.mkdirSync(outDir, { recursive: true });
  await wb.xlsx.writeFile(path.join(outDir, file));
  console.log("wrote", path.join(outDir, file));
}

async function main() {
  const M = a("manager");
  const DL = "2026-12-20";
  await book("1-five-creators-main-paths.xlsx",
    [["C101", "Riya Kapoor", "riya", "Skincare", 10000, 14000], ["C102", "Arjun Mehta", "arjun", "Lifestyle", 12000, 16000], ["C103", "Meera Iyer", "meera", "Beauty", 8000, 11000], ["C104", "Kabir Singh", "kabir", "Fitness", 9000, 12000], ["C105", "Zoya Khan", "zoya", "Skincare", 15000, 20000]],
    [["INV-101", "C101", "Glow Serum Launch", "1 Reel and 2 Stories", DL, M], ["INV-102", "C102", "Glow Serum Launch", "1 Reel and 2 Stories", DL, M], ["INV-103", "C103", "Glow Serum Launch", "1 Reel and 2 Stories", DL, M], ["INV-104", "C104", "Glow Serum Launch", "1 Reel and 2 Stories", DL, M], ["INV-105", "C105", "Glow Serum Launch", "1 Reel and 2 Stories", DL, M]]);
  await book("2-four-creators-tricky-replies.xlsx",
    [["C201", "Ananya Rao", "ananya", "Beauty", 10000, 14000], ["C202", "Dev Malhotra", "dev", "Grooming", 10000, 14000], ["C203", "Isha Nair", "isha", "Skincare", 9000, 13000], ["C204", "Rohan Das", "rohan", "Lifestyle", 11000, 15000]],
    [["INV-201", "C201", "Night Cream Drop", "1 Reel", DL, M], ["INV-202", "C202", "Night Cream Drop", "1 Reel", DL, M], ["INV-203", "C203", "Night Cream Drop", "1 Reel", DL, M], ["INV-204", "C204", "Night Cream Drop", "1 Reel", DL, M]]);
  await book("3-bad-file-unknown-creator.xlsx",
    [["C301", "Tara Sen", "tara", "Skincare", 10000, 14000]],
    [["INV-301", "C301", "Bad File Test", "1 Reel", DL, M], ["INV-302", "C999", "Bad File Test", "1 Reel", DL, M]]);
  await book("4-bad-file-missing-sheet.xlsx", [["C401", "Neel Shah", "neel", "Skincare", 10000, 14000]], [], { dropSheet: "Invitations" });
  await book("5-bad-file-creator-without-email.xlsx",
    [["C501", "Sana Ali", "", "Beauty", 10000, 14000]],
    [["INV-501", "C501", "Bad File Test", "1 Reel", DL, M]]);
}
main();
