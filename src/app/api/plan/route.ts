import { NextRequest } from "next/server";
import { z } from "zod";
import { planBest } from "@/lib/engine";
import { ok, fail, handler } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Body = z.object({
  titleId: z.string().uuid(),
  creativeId: z.string().uuid(),
  limit: z.number().int().min(1).max(50).optional(),
});

export async function POST(req: NextRequest) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid body");
  const { titleId, creativeId, limit } = parsed.data;
  return handler(async () => ok(await planBest(titleId, creativeId, limit ?? 8)));
}
