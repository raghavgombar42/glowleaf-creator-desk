import postgres from "postgres";
import { serverlessUrl } from "../lib/db";

// Checks the Supabase transaction pooler (what Vercel uses) handles our query patterns,
// including 20 parallel clients (the session pooler stops at 15). Prints no secrets.
// Run: npx tsx --env-file=.env.local scripts/check-pooler.ts
async function main() {
  const raw = (process.env.DATABASE_URL ?? "").trim();
  const url = serverlessUrl(raw, true);
  console.log(`pooler host: ${/pooler\.supabase\.com/.test(url) ? "yes" : "NO (not a Supabase pooler URL)"}, port: ${url.match(/:(\d+)\//)?.[1]}`);
  const clients = Array.from({ length: 20 }, () => postgres(url, { max: 1, prepare: false, connect_timeout: 15, onnotice: () => {} }));
  try {
    const r = await Promise.all(clients.map((c) => c`select 1 as one`));
    console.log(`✅ 20 parallel clients: ${r.length} answered`);
    const c = clients[0];
    const n = await c.begin(async (tx) => {
      await tx.unsafe(`create temp table if not exists _probe (x int) on commit drop`);
      await tx.unsafe(`insert into _probe values (1), (2)`);
      const [row] = await tx.unsafe(`select count(*)::int as n from _probe`);
      return row.n;
    });
    console.log(`✅ transaction works (${n} rows)`);
    const [p] = await c.unsafe(`select count(*)::int as n from runs`, []);
    console.log(`✅ parameterised query on app tables works (runs: ${p.n})`);
  } catch (e) {
    console.log(`❌ ${(e as Error).message}`);
  } finally {
    await Promise.all(clients.map((c) => c.end()));
  }
}
main();
