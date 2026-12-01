// Runs the dashboard's page queries against the real database the way Vercel does
// (transaction pooler), with a timer on each. Prints no secrets.
// Run: npx tsx --env-file=.env.local scripts/check-queries.ts
process.env.VERCEL = "1";
import { getDb } from "../lib/db";
import { deskStats, listRuns, needsReview, recentActivity } from "../lib/queries";

const timed = async <T,>(name: string, p: Promise<T>) => {
  const t = Date.now();
  const r = await Promise.race([p.then(() => "ok"), new Promise<string>((res) => setTimeout(() => res("TIMEOUT 15s"), 15_000))]).catch((e) => `ERR ${(e as Error).message}`);
  console.log(`${name.padEnd(28)} ${r} ${Date.now() - t}ms`);
};

async function main() {
  const db = await getDb();
  await timed("select 1", db.q("select 1"));
  await timed("listRuns (alone)", listRuns(db, 8));
  await timed("deskStats (alone)", deskStats(db));
  await timed("needsReview (alone)", needsReview(db, 5));
  await timed("recentActivity (alone)", recentActivity(db, 20));
  await timed("overview: 4 in parallel", Promise.all([listRuns(db, 8), deskStats(db), needsReview(db, 5), db.q(`select at from kv where k = 'last_tick'`)]));
  await timed("stress: 15 queries + a tx", Promise.all([
    ...Array.from({ length: 15 }, () => listRuns(db, 8)),
    db.tx(async (t) => { await t.q("select 1"); await t.q("select count(*) from runs"); }),
  ]));
  await db.close();
  process.exit(0);
}
main();
