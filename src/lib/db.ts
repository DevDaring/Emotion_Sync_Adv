/**
 * Dual-driver database access.
 *
 *   DB_DRIVER=pg        -> node-postgres direct connection (local Docker pgvector)
 *   DB_DRIVER=data-api  -> Amazon RDS Data API (Aurora Serverless v2 + Secrets Mgr)
 *
 * Queries are authored once using :named parameters. The pg path rewrites them
 * to $1..$n positional params; the Data API path maps them to typed parameter
 * objects. Vectors and jsonb are passed as strings and cast in SQL (::vector,
 * ::jsonb) so both drivers behave identically.
 */
import { Pool } from "pg";
import {
  RDSDataClient,
  ExecuteStatementCommand,
  type SqlParameter,
} from "@aws-sdk/client-rds-data";
import { env } from "./env";

export type Param = string | number | boolean | null;
export type Params = Record<string, Param>;

// ----------------------------------------------------------------------------
// pg driver
// ----------------------------------------------------------------------------
let _pool: Pool | null = null;
function pool(): Pool {
  if (_pool) return _pool;
  const ssl = env.db.ssl ? { rejectUnauthorized: false } : undefined;
  _pool = env.db.url
    ? new Pool({ connectionString: env.db.url, ssl, max: 5 })
    : new Pool({
        host: env.db.host,
        port: env.db.port,
        user: env.db.user,
        password: env.db.password,
        database: env.db.database,
        ssl,
        max: 5,
      });
  return _pool;
}

/** Rewrite :name params to $1..$n, ignoring ::type casts. */
function toPositional(sql: string, params: Params): { text: string; values: Param[] } {
  const values: Param[] = [];
  const order: string[] = [];
  const text = sql.replace(/(?<!:):([a-zA-Z_][a-zA-Z0-9_]*)/g, (_m, name: string) => {
    if (!(name in params)) {
      throw new Error(`Missing SQL parameter :${name}`);
    }
    let pos = order.indexOf(name);
    if (pos === -1) {
      order.push(name);
      values.push(params[name]);
      pos = order.length - 1;
    }
    return `$${pos + 1}`;
  });
  return { text, values };
}

// ----------------------------------------------------------------------------
// Data API driver
// ----------------------------------------------------------------------------
let _rds: RDSDataClient | null = null;
function rds(): RDSDataClient {
  if (!_rds) _rds = new RDSDataClient({ region: env.aws.region });
  return _rds;
}

// Aurora Serverless v2 can pause/scale-to-zero and the Data API HTTP endpoint
// briefly reports "not enabled" while the cluster resumes. These are transient;
// retry with backoff so the app is resilient on a cold cluster (and on Vercel).
const TRANSIENT = /resuming|being enabled|not enabled|not currently available|warming up|throttl/i;
const TRANSIENT_NAMES = new Set([
  "HttpEndpointNotEnabledException",
  "DatabaseResumingException",
  "ServiceUnavailableError",
  "ThrottlingException",
]);

async function sendStatement(cmd: ExecuteStatementCommand, attempts = 8) {
  let delay = 1500;
  for (let i = 0; i < attempts; i++) {
    try {
      return await rds().send(cmd);
    } catch (e) {
      const name = (e as { name?: string })?.name ?? "";
      const msg = (e as { message?: string })?.message ?? "";
      const transient = TRANSIENT_NAMES.has(name) || TRANSIENT.test(msg);
      if (!transient || i === attempts - 1) throw e;
      await new Promise((r) => setTimeout(r, delay));
      delay = Math.min(Math.round(delay * 1.6), 8000);
    }
  }
  throw new Error("unreachable");
}

function dataApiParams(params: Params): SqlParameter[] {
  return Object.entries(params).map(([name, v]): SqlParameter => {
    if (v === null || v === undefined) return { name, value: { isNull: true } };
    if (typeof v === "boolean") return { name, value: { booleanValue: v } };
    if (typeof v === "number") {
      return Number.isInteger(v)
        ? { name, value: { longValue: v } }
        : { name, value: { doubleValue: v } };
    }
    return { name, value: { stringValue: String(v) } };
  });
}

// ----------------------------------------------------------------------------
// Public API
// ----------------------------------------------------------------------------

/** Run a parameterised query and return rows as plain objects. */
export async function query<T = Record<string, unknown>>(
  sql: string,
  params: Params = {},
): Promise<T[]> {
  if (env.db.driver === "data-api") {
    const out = await sendStatement(
      new ExecuteStatementCommand({
        resourceArn: env.db.resourceArn,
        secretArn: env.db.secretArn,
        database: env.db.dataApiDatabase,
        sql,
        parameters: dataApiParams(params),
        formatRecordsAs: "JSON",
      }),
    );
    if (!out.formattedRecords) return [];
    return JSON.parse(out.formattedRecords) as T[];
  }
  const { text, values } = toPositional(sql, params);
  const res = await pool().query(text, values);
  return res.rows as T[];
}

/** Convenience: first row or null. */
export async function queryOne<T = Record<string, unknown>>(
  sql: string,
  params: Params = {},
): Promise<T | null> {
  const rows = await query<T>(sql, params);
  return rows[0] ?? null;
}

/** Execute DDL / a statement that returns no rows (no parameters). */
export async function exec(sql: string): Promise<void> {
  if (env.db.driver === "data-api") {
    await sendStatement(
      new ExecuteStatementCommand({
        resourceArn: env.db.resourceArn,
        secretArn: env.db.secretArn,
        database: env.db.dataApiDatabase,
        sql,
      }),
    );
    return;
  }
  await pool().query(sql);
}

/** Format a number[] as a pgvector literal: [0.1,0.2,...]. */
export function vecLiteral(vec: number[]): string {
  return `[${vec.map((x) => (Number.isFinite(x) ? x : 0)).join(",")}]`;
}

/** Normalise a value that may come back as a Postgres array literal or JSON. */
export function asStringArray(v: unknown): string[] {
  if (Array.isArray(v)) return v as string[];
  if (typeof v !== "string" || v.length === 0) return [];
  const s = v.trim();
  if (s.startsWith("[")) {
    try {
      return JSON.parse(s) as string[];
    } catch {
      /* fall through */
    }
  }
  if (s.startsWith("{") && s.endsWith("}")) {
    const inner = s.slice(1, -1);
    if (!inner) return [];
    return inner.split(",").map((x) => x.replace(/^"|"$/g, ""));
  }
  return [s];
}

/** Normalise a value that may come back as a JSON string or an object. */
export function asJson<T>(v: unknown, fallback: T): T {
  if (v === null || v === undefined) return fallback;
  if (typeof v === "string") {
    try {
      return JSON.parse(v) as T;
    } catch {
      return fallback;
    }
  }
  return v as T;
}

export async function closePool(): Promise<void> {
  if (_pool) {
    await _pool.end();
    _pool = null;
  }
}
