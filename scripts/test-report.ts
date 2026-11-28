import { execSync } from "node:child_process";
import fs from "node:fs";

// Runs the suite and writes lib/test-report.json, which the How it works page shows.
// Only real results: if the run fails to produce JSON, nothing is written.

const GROUPS: [string, string][] = [
  ["File checks", "validate.test.ts"],
  ["Fee & reply rules", "engine.test.ts"],
  ["Reply reader", "reader.test.ts"],
  ["End-to-end runs (fake mailbox)", "desk.test.ts"],
];

const tmp = ".data/vitest-report.json";
fs.mkdirSync(".data", { recursive: true });
try {
  execSync(`npx vitest run --reporter=json --outputFile=${tmp}`, { stdio: "ignore" });
} catch {
  /* failures are still written to the report */
}
const j = JSON.parse(fs.readFileSync(tmp, "utf8"));
const files = j.testResults as { name: string; assertionResults: { status: string }[] }[];
const groups = GROUPS.map(([name, file]) => {
  const f = files.find((x) => x.name.replace(/\\/g, "/").endsWith(file));
  const res = f?.assertionResults ?? [];
  return { name, passed: res.filter((r) => r.status === "passed").length, total: res.length };
});
const out = {
  ran_at_ist: new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) + " IST",
  passed: j.numPassedTests,
  total: j.numTotalTests,
  groups,
  note: "End-to-end runs use a real Postgres database, a fake mailbox and a fake clock, so the two-hour window runs in seconds. Live email tests with real inboxes are recorded separately in docs/LIVE-TESTS.md.",
};
fs.writeFileSync("lib/test-report.json", JSON.stringify(out, null, 2) + "\n");
console.log(`${out.passed}/${out.total}`, groups.map((g) => `${g.name} ${g.passed}/${g.total}`).join(" · "));
