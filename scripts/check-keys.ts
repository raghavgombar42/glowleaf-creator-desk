import postgres from "postgres";

// Checks every key in .env.local actually works, without printing any of them.
// Run: npx tsx --env-file=.env.local scripts/check-keys.ts

const ok = (m: string) => console.log(`✅ ${m}`);
const bad = (m: string) => console.log(`❌ ${m}`);
const env = (k: string) => (process.env[k] ?? "").trim();

async function main() {
  // Database
  if (!env("DATABASE_URL")) bad("DATABASE_URL is empty");
  else {
    const url = env("DATABASE_URL");
    if (/\[YOUR-PASSWORD\]/.test(url)) bad("DATABASE_URL still contains [YOUR-PASSWORD]");
    else if (!/:(5432|6543)\//.test(url)) bad("DATABASE_URL should be a Supabase pooler string (port 5432 or 6543)");
    try {
      const sql = postgres(url, { max: 1, connect_timeout: 10, prepare: false });
      const [r] = await sql`select current_database() as db, version() as v`;
      ok(`Database reachable (${r.db}, ${String(r.v).split(" ").slice(0, 2).join(" ")})`);
      await sql.end();
    } catch (e) {
      bad(`Database: ${(e as Error).message}`);
    }
  }

  // Gmail
  const g = ["DESK_EMAIL", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REFRESH_TOKEN"].filter((k) => !env(k));
  if (g.length) bad(`Gmail: empty ${g.join(", ")}`);
  else {
    const tok = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: env("GOOGLE_CLIENT_ID"), client_secret: env("GOOGLE_CLIENT_SECRET"), refresh_token: env("GOOGLE_REFRESH_TOKEN"), grant_type: "refresh_token" }),
    });
    const tj = await tok.json();
    if (!tok.ok) bad(`Gmail token refused: ${tj.error} ${tj.error_description ?? ""}`);
    else {
      const scopes = String(tj.scope ?? "");
      const prof = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", { headers: { Authorization: `Bearer ${tj.access_token}` } });
      const pj = await prof.json();
      if (!prof.ok) bad(`Gmail API: ${pj?.error?.message}`);
      else if (String(pj.emailAddress).toLowerCase() !== env("DESK_EMAIL").toLowerCase()) bad(`Token belongs to a different mailbox than DESK_EMAIL (check you signed in as the desk Gmail)`);
      else ok(`Gmail connected as DESK_EMAIL, scope ${scopes.includes("gmail.modify") ? "gmail.modify ✓" : `MISSING gmail.modify (got: ${scopes})`}`);
    }
  }

  // Model
  if (env("AZURE_OPENAI_API_KEY")) {
    if (!env("AZURE_OPENAI_ENDPOINT")) bad("Azure key set but AZURE_OPENAI_ENDPOINT is empty (ask Mesa for the endpoint URL)");
    else if (!env("AZURE_OPENAI_DEPLOYMENT")) bad("Azure key set but AZURE_OPENAI_DEPLOYMENT is empty (ask Mesa for the deployment name)");
    else {
      const { readByAI } = await import("../lib/reader");
      const s = { deliverables: "1 Reel", post_deadline: "2026-12-15", current_offer: 10000 } as never;
      const r = await readByAI("Yes, happy to do it!", s, "Fee: ₹10,000");
      r.ok ? ok(`Azure OpenAI works (${r.model}, ${r.ms} ms, read "Yes, happy to do it!" as ${r.reading?.intent})`) : bad(`Azure OpenAI: ${r.error}`);
    }
  }
  if (env("GEMINI_API_KEY")) {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=100", { headers: { "x-goog-api-key": env("GEMINI_API_KEY") } });
    const j = await r.json();
    if (!r.ok) bad(`Gemini key: ${j?.error?.message}`);
    else {
      const want = (env("MODEL_ID") || "google/gemini-3.8-flash").replace(/^google\//, "");
      const names = (j.models ?? []).map((m: { name: string }) => m.name.replace("models/", ""));
      ok(`Gemini key works; ${names.includes(want) ? `${want} available` : `${want} NOT listed. Flash models: ${names.filter((n: string) => /flash/.test(n)).slice(0, 6).join(", ")}`}`);
    }
  } else if (env("OPENROUTER_API_KEY")) {
    const r = await fetch("https://openrouter.ai/api/v1/key", { headers: { Authorization: `Bearer ${env("OPENROUTER_API_KEY")}` } });
    r.ok ? ok("OpenRouter key works") : bad(`OpenRouter key refused (HTTP ${r.status})`);
  } else if (!env("AZURE_OPENAI_API_KEY")) bad("No model key: the rules-only reader will be used");

  env("CRON_SECRET").length >= 24 ? ok("CRON_SECRET set") : bad("CRON_SECRET missing or short");
}
main();
