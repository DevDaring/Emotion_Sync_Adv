/**
 * Ad video generation via Amazon Bedrock Nova Reel.
 *
 * Nova Reel is asynchronous: StartAsyncInvoke kicks off a job that writes the
 * finished MP4 to S3; GetAsyncInvoke reports progress. We therefore start the
 * job, persist the invocation ARN, and let the UI poll a status route. When the
 * job completes we hand back a short-lived presigned S3 URL for playback.
 *
 * MULTI_SHOT_MANUAL renders one 6-second shot per entry, each optionally
 * conditioned on a character image (image-to-video). See:
 * https://docs.aws.amazon.com/nova/latest/userguide/video-gen-code-examples2.html
 */
import { randomUUID } from "node:crypto";
import {
  BedrockRuntimeClient,
  StartAsyncInvokeCommand,
  GetAsyncInvokeCommand,
} from "@aws-sdk/client-bedrock-runtime";
import { S3Client, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { PollyClient, SynthesizeSpeechCommand, type Engine, type VoiceId } from "@aws-sdk/client-polly";
import { env, aiIsMock } from "./env";
import type { RenderStatus } from "./types";

export interface ShotInput {
  text: string;
  imageBase64?: string | null;
  imageFormat?: "png" | "jpeg";
}

export interface StartResult {
  invocationArn: string;
  outputUri: string;
}

let _brt: BedrockRuntimeClient | null = null;
function brt(): BedrockRuntimeClient {
  if (!_brt) _brt = new BedrockRuntimeClient({ region: env.aws.region });
  return _brt;
}
let _s3: S3Client | null = null;
function s3(): S3Client {
  if (!_s3) _s3 = new S3Client({ region: env.aws.region });
  return _s3;
}
let _polly: PollyClient | null = null;
function polly(): PollyClient {
  if (!_polly) _polly = new PollyClient({ region: env.aws.region });
  return _polly;
}

function splitS3(uri: string): { bucket: string; keyDir: string } {
  const without = uri.replace(/^s3:\/\//, "");
  const slash = without.indexOf("/");
  return { bucket: without.slice(0, slash), keyDir: without.slice(slash + 1).replace(/\/+$/, "") };
}

function stripDataUrl(b64: string): string {
  const i = b64.indexOf(",");
  return b64.startsWith("data:") && i !== -1 ? b64.slice(i + 1) : b64;
}

/** Nova Reel caps a manual storyboard at 20 shots (6s each → 120s). */
export function shotsForDuration(durationS: number): number {
  return Math.max(2, Math.min(20, Math.round(durationS / 6)));
}

export async function startRender(
  shots: ShotInput[],
  opts: { seed?: number } = {},
): Promise<StartResult> {
  const id = randomUUID();
  if (aiIsMock()) {
    return { invocationArn: `mock:${id}`, outputUri: `mock://${id}` };
  }
  if (!env.video.bucket) throw new Error("S3_VIDEO_BUCKET is not configured");

  const prefix = env.video.prefix.replace(/^\/+|\/+$/g, "");
  const s3Uri = `s3://${env.video.bucket}/${prefix}/${id}/`;

  const modelShots = shots.slice(0, 20).map((s) => {
    const shot: Record<string, unknown> = { text: s.text.slice(0, 512) || "A cinematic product moment." };
    if (s.imageBase64) {
      shot.image = {
        format: s.imageFormat ?? "png",
        source: { bytes: stripDataUrl(s.imageBase64) },
      };
    }
    return shot;
  });

  const out = await brt().send(
    new StartAsyncInvokeCommand({
      modelId: env.video.modelId,
      modelInput: {
        taskType: "MULTI_SHOT_MANUAL",
        multiShotManualParams: { shots: modelShots },
        videoGenerationConfig: {
          fps: 24,
          dimension: "1280x720",
          seed: opts.seed ?? Math.floor(Math.random() * 2_000_000),
        },
      } as unknown as Record<string, never>,
      outputDataConfig: { s3OutputDataConfig: { s3Uri } },
    }),
  );
  if (!out.invocationArn) throw new Error("Nova Reel did not return an invocationArn");
  return { invocationArn: out.invocationArn, outputUri: s3Uri };
}

export async function getRender(
  invocationArn: string,
): Promise<{ status: RenderStatus; outputUri: string | null; error?: string }> {
  if (invocationArn.startsWith("mock:")) {
    return { status: "COMPLETED", outputUri: invocationArn.replace("mock:", "mock://") };
  }
  const out = await brt().send(new GetAsyncInvokeCommand({ invocationArn }));
  const s = (out.status ?? "InProgress").toLowerCase();
  const status: RenderStatus =
    s === "completed" ? "COMPLETED" : s === "failed" ? "FAILED" : "INPROGRESS";
  return {
    status,
    outputUri: out.outputDataConfig?.s3OutputDataConfig?.s3Uri ?? null,
    error: out.failureMessage,
  };
}

/** A short-lived URL the browser can use to play / download the finished video. */
export async function presignVideo(outputUri: string): Promise<{ url: string; isMock: boolean }> {
  if (outputUri.startsWith("mock://")) {
    return { url: mockPoster(), isMock: true };
  }
  // outputUri = s3://bucket/prefix/<id>/   →   key = prefix/<id>/output.mp4
  const without = outputUri.replace(/^s3:\/\//, "");
  const slash = without.indexOf("/");
  const bucket = without.slice(0, slash);
  const keyDir = without.slice(slash + 1).replace(/\/+$/, "");
  const key = `${keyDir}/output.mp4`;
  // Force video/mp4 so the browser inline-plays it (Nova Reel stores it as
  // application/octet-stream, which some browsers would download instead).
  const url = await getSignedUrl(
    s3(),
    new GetObjectCommand({ Bucket: bucket, Key: key, ResponseContentType: "video/mp4" }),
    { expiresIn: 3600 },
  );
  return { url, isMock: false };
}

/**
 * Synthesise the ad voiceover with Amazon Polly and store it next to the video.
 * Returns the audio's s3:// URI, or null if mock / no text / Polly unavailable
 * (so the video still ships, just silent). The player layers it in sync.
 */
export async function synthesizeNarration(outputUri: string, text: string): Promise<string | null> {
  const clean = (text ?? "").trim();
  if (aiIsMock() || !clean || outputUri.startsWith("mock://") || !env.video.bucket) return null;
  try {
    const res = await polly().send(
      new SynthesizeSpeechCommand({
        Engine: env.video.voiceEngine as Engine,
        VoiceId: env.video.voiceId as VoiceId,
        OutputFormat: "mp3",
        Text: clean.slice(0, 2900),
      }),
    );
    const bytes = await res.AudioStream!.transformToByteArray();
    const { bucket, keyDir } = splitS3(outputUri);
    const key = `${keyDir}/narration.mp3`;
    await s3().send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes, ContentType: "audio/mpeg" }));
    return `s3://${bucket}/${key}`;
  } catch (e) {
    if (process.env.DEBUG_AI) console.error("[polly]", e);
    return null;
  }
}

/** Presign an arbitrary .mp4 (e.g. the MediaConvert-muxed final file). */
export async function presignMp4(s3Uri: string): Promise<string> {
  const { bucket, keyDir } = splitS3(s3Uri);
  return getSignedUrl(
    s3(),
    new GetObjectCommand({ Bucket: bucket, Key: keyDir, ResponseContentType: "video/mp4" }),
    { expiresIn: 3600 },
  );
}

export async function presignAudio(audioUri: string | null): Promise<string | null> {
  if (!audioUri || audioUri.startsWith("mock://")) return null;
  const { bucket, keyDir } = splitS3(audioUri);
  return getSignedUrl(
    s3(),
    new GetObjectCommand({ Bucket: bucket, Key: keyDir, ResponseContentType: "audio/mpeg" }),
    { expiresIn: 3600 },
  );
}

/** A generated poster shown in mock mode (no real video is produced offline). */
export function mockPoster(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#13203f"/><stop offset="1" stop-color="#0a0f1d"/></linearGradient></defs>
  <rect width="1280" height="720" fill="url(#g)"/>
  <circle cx="640" cy="330" r="70" fill="none" stroke="#5b78f6" stroke-width="6"/>
  <polygon points="620,300 620,360 675,330" fill="#5b78f6"/>
  <text x="640" y="470" text-anchor="middle" font-family="Georgia,serif" font-size="40" fill="#e7ecf6">Mock ad preview</text>
  <text x="640" y="515" text-anchor="middle" font-family="sans-serif" font-size="20" fill="#94a3c4">Set AI_PROVIDER=bedrock to render a real Nova Reel video</text>
</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}
