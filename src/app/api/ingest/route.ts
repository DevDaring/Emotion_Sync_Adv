import { NextRequest } from "next/server";
import { z } from "zod";
import { ingestScript } from "@/lib/engine";
import { ok, fail, handler } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Ingest embeds every scene; give it room on serverless.
export const maxDuration = 300;

const Body = z.object({
  name: z.string().min(1).max(200),
  script: z.string().min(20, "Script is too short"),
  kind: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid body");
  const { name, script, kind } = parsed.data;
  return handler(async () => ok(await ingestScript(name, script, kind)));
}
