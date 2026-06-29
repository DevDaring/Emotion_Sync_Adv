import { NextRequest } from "next/server";
import { z } from "zod";
import { optimiseYield } from "@/lib/engine";
import { ok, fail, handler } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const Body = z.object({
  titleId: z.string().uuid(),
  creativeIds: z.array(z.string().uuid()).min(1).max(50),
});

export async function POST(req: NextRequest) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid body");
  const { titleId, creativeIds } = parsed.data;
  return handler(async () => ok(await optimiseYield(titleId, creativeIds)));
}
