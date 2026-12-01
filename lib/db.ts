import os from "node:os";
import path from "node:path";
import postgres from "postgres";

// One tiny interface over two engines: Supabase Postgres in production (DATABASE_URL set),
// an in-process PGlite for local runs and tests. Same SQL for both.

export type Row = Record<string, any>;
export interface Db {
  q<T extends Row = Row>(text: string, params?: unknown[]): Promise<T[]>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export const SCHEMA = `
create table if not exists runs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  mode text not null check (mode in ('live','simulation')),
  file_name text not null,
  file_hash text not null,
  status text not null default 'running' check (status in ('running','done')),
  hard_stop_at timestamptz not null,
  finished_at timestamptz,
  sim_offset_min integer not null default 0,
  warnings jsonb not null default '[]'
);
create unique index if not exists runs_one_open_per_file on runs(file_hash, mode) where status = 'running';

create table if not exists uploads (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  ip_hash text not null,
  file_name text,
  file_hash text,
  mode text,
  outcome text not null,
  errors jsonb not null default '[]',
  run_id uuid
);
create index if not exists uploads_ip_time on uploads(ip_hash, created_at);

create table if not exists invitations (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references runs(id) on delete cascade,
  seq integer not null,
  invite_id text not null,
  creator_id text not null,
  creator_name text not null,
  creator_email text not null,
  creator_email_norm text not null,
  niche text not null default '',
  standard_fee integer not null,
  max_fee integer not null,
  campaign text not null,
  deliverables text not null,
  post_deadline text not null,
  manager_email text not null,
  phase text not null,
  last_ask text,
  current_offer integer not null,
  max_offer_used boolean not null default false,
  clarification_used boolean not null default false,
  reminder_sent boolean not null default false,
  questions_answered integer not null default 0,
  ever_replied boolean not null default false,
  status text,
  agreed_fee integer,
  closed_reason text,
  escalation_reason text,
  last_sent_at timestamptz,
  last_reply_at timestamptz,
  closed_at timestamptz,
  gmail_thread_id text,
  last_rfc_id text,
  undelivered boolean not null default false,
  version integer not null default 0,
  unique (run_id, invite_id),
  check (agreed_fee is null or agreed_fee <= max_fee)
);
create index if not exists inv_thread on invitations(gmail_thread_id);
create index if not exists inv_open on invitations(phase) where phase <> 'closed';

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  run_id uuid references runs(id) on delete cascade,
  invitation_id uuid references invitations(id) on delete cascade,
  direction text not null check (direction in ('out','in')),
  kind text not null,
  to_addr text not null,
  from_addr text,
  subject text not null,
  body text not null,
  idem_key text unique,
  status text not null check (status in ('queued','sending','sent','failed','simulated','received')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error text,
  sent_at timestamptz,
  gmail_message_id text,
  gmail_thread_id text,
  rfc_message_id text,
  in_reply_to text
);
create index if not exists msg_queue on messages(status, next_attempt_at) where status = 'queued';
create index if not exists msg_run on messages(run_id, created_at);

create table if not exists inbound (
  gmail_message_id text primary key,
  received_at timestamptz not null default now(),
  from_addr text,
  subject text,
  run_id uuid,
  invitation_id uuid,
  matched_by text,
  late boolean not null default false,
  note text
);

create table if not exists events (
  id bigserial primary key,
  at timestamptz not null default now(),
  run_id uuid,
  invitation_id uuid,
  type text not null,
  message text not null,
  detail jsonb not null default '{}'
);
create index if not exists events_run on events(run_id, at);

create table if not exists suppressions (
  email_norm text not null,
  scope text not null,
  created_at timestamptz not null default now(),
  invitation_id uuid,
  note text,
  primary key (email_norm, scope)
);

create table if not exists leases (
  name text primary key,
  holder text,
  until timestamptz not null default now()
);

create table if not exists kv (
  k text primary key,
  v jsonb not null,
  at timestamptz not null default now()
);
`;

/** `next dev` on a laptop never touches the real database or the real Gmail, so local
 *  experiments can't leak into the live desk. Set USE_REAL_SERVICES=1 to override. */
export const localDevOnly = () => process.env.NODE_ENV === "development" && process.env.USE_REAL_SERVICES !== "1";

// One instance per process, even when Next bundles this module into several routes.
const G = globalThis as unknown as { __glowleafDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  if (!G.__glowleafDb) {
    G.__glowleafDb = (process.env.DATABASE_URL && !localDevOnly() ? pgDb(process.env.DATABASE_URL) : liteDb(process.env.PGLITE_DIR ?? path.join(os.tmpdir(), "glowleaf-creator-desk-pglite"))).catch((e) => {
      G.__glowleafDb = undefined;
      throw e;
    });
  }
  return G.__glowleafDb;
}

/** For tests: a fresh in-memory database. */
export async function memoryDb(): Promise<Db> {
  const db = await liteDb(undefined);
  await db.q(SCHEMA);
  return db;
}

export async function ensureSchema(db: Db) {
  await db.q(SCHEMA);
}

/** On Vercel every function instance opens its own connections, and Supabase's session
 *  pooler (port 5432) allows only 15 clients in total. The transaction pooler (same host,
 *  port 6543) is built for serverless, so use it there. Nothing here needs session state:
 *  the clock lease is a row, not an advisory lock, and prepared statements are off. */
export function serverlessUrl(url: string, onVercel = !!process.env.VERCEL): string {
  const u = url.trim();
  return onVercel ? u.replace(/(pooler\.supabase\.com):5432\//, "$1:6543/") : u;
}

/** At most `n` tasks at once; the rest wait their turn. */
function limiter(n: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T,>(task: () => Promise<T>): Promise<T> => {
    if (active >= n) await new Promise<void>((r) => waiting.push(r));
    active++;
    try {
      return await task();
    } finally {
      active--;
      waiting.shift()?.();
    }
  };
}

const PG_MAX = 3;

async function pgDb(url: string): Promise<Db> {
  const sql = postgres(serverlessUrl(url), { max: PG_MAX, idle_timeout: 5, max_lifetime: 60 * 5, connect_timeout: 10, prepare: false, onnotice: () => {} });
  // postgres.js pipelines extra queries onto a busy connection when more run at once than it has
  // connections. Supabase's transaction pooler never answers a pipelined query, so the page hangs
  // (found 1 Dec: four parallel dashboard queries hung; each alone took ~50 ms). Never run more
  // statements at once than there are connections. A transaction holds one slot until it ends;
  // statements inside it use its own connection.
  const slot = limiter(PG_MAX);
  const wrap = (s: postgres.Sql | postgres.TransactionSql, inTx: boolean): Db => ({
    q: async (text, params = []) =>
      inTx ? ((await s.unsafe(text, params as any[])) as any) : slot(async () => (await s.unsafe(text, params as any[])) as any),
    tx: async (fn) => {
      if (inTx) return fn(wrap(s, true));
      return slot(() => (sql.begin(async (t) => fn(wrap(t, true))) as unknown) as Promise<any>);
    },
    close: async () => { await sql.end({ timeout: 2 }); },
  });
  return wrap(sql, false);
}

async function liteDb(dir: string | undefined): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const lite = dir ? new PGlite(dir) : new PGlite();
  let inTx = false;
  const self: Db = {
    q: async (text, params = []) => {
      if (params.length === 0 && /;\s*\S/.test(text)) {
        await lite.exec(text);
        return [];
      }
      const r = await lite.query(text, params as any[]);
      return r.rows as any;
    },
    tx: async (fn) => {
      if (inTx) return fn(self);
      inTx = true;
      try {
        return await lite.transaction(async (t) => {
          const inner: Db = {
            q: async (text, params = []) => (await t.query(text, params as any[])).rows as any,
            tx: async (f) => f(inner),
            close: async () => {},
          };
          return fn(inner);
        });
      } finally {
        inTx = false;
      }
    },
    close: async () => { await lite.close(); },
  };
  if (dir) await self.q(SCHEMA);
  return self;
}
