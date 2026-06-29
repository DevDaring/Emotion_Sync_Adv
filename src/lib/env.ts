/**
 * Central environment access. Nothing else in the codebase reads process.env
 * directly, so there is exactly one place that defines configuration and there
 * are no secrets hard-coded anywhere — every value comes from .env / Vercel.
 */

function str(name: string, fallback = ""): string {
  const v = process.env[name];
  return v === undefined || v === "" ? fallback : v;
}

function num(name: string, fallback: number): number {
  const v = process.env[name];
  if (v === undefined || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function bool(name: string, fallback: boolean): boolean {
  const v = process.env[name];
  if (v === undefined || v === "") return fallback;
  return ["1", "true", "yes", "on"].includes(v.toLowerCase());
}

export type AiProvider = "bedrock" | "mock";
export type DbDriver = "pg" | "data-api";

export const env = {
  ai: {
    provider: str("AI_PROVIDER", "mock").toLowerCase() as AiProvider,
    embedModelId: str("BEDROCK_EMBED_MODEL_ID", "amazon.titan-embed-text-v2:0"),
    // Text LLM. Defaults to first-party Amazon Nova Lite (billed through normal
    // AWS, no Marketplace subscription). Falls back to the legacy CLAUDE var.
    textModelId: str("BEDROCK_TEXT_MODEL_ID", str("BEDROCK_CLAUDE_MODEL_ID", "amazon.nova-lite-v1:0")),
    imageModelId: str("BEDROCK_IMAGE_MODEL_ID", "amazon.nova-canvas-v1:0"),
    embedDim: num("EMBED_DIM", 1024),
    enableImageGen: bool("ENABLE_IMAGE_GEN", true),
  },
  // Nova Reel video generation (async → S3). Only used by the Ad Studio.
  video: {
    modelId: str("VIDEO_MODEL_ID", "amazon.nova-reel-v1:1"),
    bucket: str("S3_VIDEO_BUCKET"),
    prefix: str("S3_VIDEO_PREFIX", "renders/"),
    costPerSecond: num("VIDEO_COST_PER_SECOND", 0.08),
    // Comma-separated voucher codes that gate paid video generation. If empty,
    // generation is open (fine for local/mock). Validated server-side only.
    accessCodes: str("VIDEO_ACCESS_CODES")
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean),
    // Amazon Polly voiceover (the ad's audible narration).
    voiceId: str("VIDEO_VOICE_ID", "Ruth"),
    voiceEngine: str("VIDEO_VOICE_ENGINE", "generative"),
    // AWS Elemental MediaConvert: mux the Polly audio into the video so the
    // single .mp4 has a real audio track (sound on playback AND download).
    muxEnabled: bool("ENABLE_VIDEO_MUX", true),
    muxRoleArn: str("MEDIACONVERT_ROLE_ARN"),
    muxEndpoint: str("MEDIACONVERT_ENDPOINT"), // optional; defaults to regional
  },
  aws: {
    region: str("AWS_REGION", "us-east-1"),
  },
  db: {
    driver: str("DB_DRIVER", "pg").toLowerCase() as DbDriver,
    // pg
    url: str("DATABASE_URL"),
    host: str("PGHOST", "localhost"),
    port: num("PGPORT", 5432),
    user: str("PGUSER", "postgres"),
    password: str("PGPASSWORD", "postgres"),
    database: str("PGDATABASE", "resonad"),
    ssl: bool("PGSSL", false),
    // data-api
    resourceArn: str("RDS_RESOURCE_ARN"),
    secretArn: str("RDS_SECRET_ARN"),
    dataApiDatabase: str("RDS_DATABASE", "resonad"),
  },
  tuning: {
    adjacencyWindow: num("ADJACENCY_WINDOW", 2),
    congruenceWeight: num("CONGRUENCE_WEIGHT", 0.6),
    breakWeight: num("BREAK_WEIGHT", 0.4),
    negativeValence: num("NEGATIVE_VALENCE_THRESHOLD", -0.3),
    peakArousal: num("PEAK_AROUSAL_THRESHOLD", 0.8),
  },
} as const;

export function aiIsMock(): boolean {
  return env.ai.provider !== "bedrock";
}
