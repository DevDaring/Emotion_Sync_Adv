import { env } from "@/lib/env";
import { query } from "@/lib/db";
import { ok, fail } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  let db = "unknown";
  let dbError: string | null = null;
  try {
    await query("SELECT 1 AS ok");
    db = "connected";
  } catch (e) {
    db = "error";
    dbError = e instanceof Error ? e.message : "db error";
  }
  const body = {
    aiProvider: env.ai.provider,
    embedModel: env.ai.provider === "bedrock" ? env.ai.embedModelId : "mock",
    textModel: env.ai.provider === "bedrock" ? env.ai.textModelId : "mock",
    embedDim: env.ai.embedDim,
    dbDriver: env.db.driver,
    db,
    dbError,
  };
  return db === "error" ? fail(JSON.stringify(body), 503) : ok(body);
}
