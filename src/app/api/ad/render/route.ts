import { NextRequest } from "next/server";
import { z } from "zod";
import { startRender, synthesizeNarration, type ShotInput } from "@/lib/video";
import { insertRender } from "@/lib/repo";
import { env } from "@/lib/env";
import { ok, fail, handler } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Returns immediately with a job id; the actual render runs async on Bedrock.
export const maxDuration = 60;

const Shot = z.object({
  text: z.string().min(1).max(512),
  vo: z.string().max(400).optional(),
  imageBase64: z.string().max(12_000_000).nullish(),
  imageFormat: z.enum(["png", "jpeg"]).optional(),
});

const Body = z.object({
  titleId: z.string().uuid().nullish(),
  sceneId: z.string().uuid().nullish(),
  topic: z.string().max(160).default(""),
  targetTone: z.string().max(160).default(""),
  durationS: z.number().int().min(12).max(120).default(36),
  accessCode: z.string().max(80).optional(),
  shots: z.array(Shot).min(1).max(20),
});

export async function POST(req: NextRequest) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid body");
  const b = parsed.data;

  // Voucher gate: if codes are configured, a valid one must be supplied. This
  // protects paid Nova Reel renders from being triggered by strangers.
  if (env.video.accessCodes.length > 0) {
    const given = (b.accessCode ?? "").trim().toUpperCase();
    const ok = env.video.accessCodes.some((c) => c.toUpperCase() === given);
    if (!ok) return fail("Invalid or missing voucher code", 403);
  }

  return handler(async () => {
    // Text-to-video: the uploaded photos informed the script via vision; we do not
    // feed them as literal frames (that capped quality and rejected transparency).
    const shots: ShotInput[] = b.shots.map((s) => ({ text: s.text }));
    const { invocationArn, outputUri } = await startRender(shots);
    const status = invocationArn.startsWith("mock:") ? "COMPLETED" : "INPROGRESS";

    // Polly voiceover from the (possibly edited) voiceover lines, stored next to
    // the video. Null if Polly is unavailable — the video still ships, just silent.
    const voText = b.shots
      .map((s) => (s.vo ?? "").trim())
      .filter(Boolean)
      .join("  ");
    const audioUri = await synthesizeNarration(outputUri, voText);

    const renderId = await insertRender({
      title_id: b.titleId ?? null,
      scene_id: b.sceneId ?? null,
      topic: b.topic,
      target_tone: b.targetTone,
      duration_s: b.durationS,
      mode: "MULTI_SHOT_MANUAL",
      shots: b.shots.map((s) => ({ text: s.text, vo: s.vo ?? "" })),
      status,
      invocation_arn: invocationArn,
      output_uri: outputUri,
      audio_uri: audioUri,
    });
    return ok({
      renderId,
      status,
      estimatedCostUsd: Number((b.durationS * env.video.costPerSecond).toFixed(2)),
    });
  });
}
