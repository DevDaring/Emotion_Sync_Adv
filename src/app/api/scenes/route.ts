import { NextRequest } from "next/server";
import { getScenes, getTitle } from "@/lib/repo";
import { ok, fail, handler } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const titleId = req.nextUrl.searchParams.get("titleId");
  if (!titleId) return fail("titleId is required");
  return handler(async () => {
    const title = await getTitle(titleId);
    if (!title) return fail("Title not found", 404);
    return ok({ title, scenes: await getScenes(titleId) });
  });
}
