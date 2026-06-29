import { NextRequest } from "next/server";
import { z } from "zod";
import { listCreatives } from "@/lib/repo";
import { createCreativeFromBrief } from "@/lib/engine";
import { ok, fail, handler } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET() {
  return handler(async () => ok(await listCreatives()));
}

const Body = z.object({
  advertiser: z.string().min(1).max(120),
  topic: z.string().min(1).max(160),
  targetTone: z.string().min(1).max(160),
  sceneContext: z.string().max(4000).optional(),
  bid_cpm: z.number().min(0).max(1000).optional(),
});

export async function POST(req: NextRequest) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid body");
  return handler(async () => ok(await createCreativeFromBrief(parsed.data)));
}
