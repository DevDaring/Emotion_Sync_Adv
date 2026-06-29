import { listTitles } from "@/lib/repo";
import { ok, handler } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return handler(async () => ok(await listTitles()));
}
