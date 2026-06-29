import { NextRequest } from "next/server";
import { z } from "zod";
import { ingestScript, planAd } from "@/lib/engine";
import { ok, fail, handler } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const Image = z.object({
  label: z.string().max(80).default(""),
  base64: z.string().max(12_000_000),
  format: z.enum(["jpeg", "png"]).default("jpeg"),
});

const Body = z
  .object({
    titleId: z.string().uuid().optional(),
    name: z.string().max(200).optional(),
    script: z.string().max(200000).optional(),
    topic: z.string().min(1).max(160),
    targetTone: z.string().min(1).max(160).default("warm, hopeful"),
    durationS: z.number().int().min(12).max(120).default(36),
    images: z.array(Image).max(8).default([]),
  })
  .refine((b) => b.titleId || (b.script && b.script.length > 20), {
    message: "Provide either titleId or a script (min 20 chars)",
  });

export async function POST(req: NextRequest) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid body");
  const b = parsed.data;
  return handler(async () => {
    let titleId = b.titleId;
    if (!titleId) {
      const res = await ingestScript(b.name || "Untitled", b.script!);
      titleId = res.titleId;
    }
    const { slot, script, characters } = await planAd(titleId, b.topic, b.targetTone, b.durationS, b.images);
    return ok({ titleId, slot, script, characters });
  });
}
