/**
 * AI layer. One interface, two implementations:
 *
 *   AI_PROVIDER=bedrock -> Amazon Bedrock (Titan Embeddings v2, Claude, Nova Canvas)
 *   AI_PROVIDER=mock    -> deterministic, fully offline (no AWS, no cost)
 *
 * The mock is not a stub: it produces feature-hashed embeddings and a lexicon-
 * based valence/arousal reading, so the whole resonance pipeline is meaningful
 * and demoable on a laptop with zero credentials.
 *
 * The valence/arousal representation follows the circumplex model of affect
 * (Russell, J. A. 1980, "A circumplex model of affect", JPSP 39(6)).
 */
import {
  BedrockRuntimeClient,
  InvokeModelCommand,
} from "@aws-sdk/client-bedrock-runtime";
import { env, aiIsMock } from "./env";
import type { EmotionAnalysis, StoryboardShot, AdScript } from "./types";

// ----------------------------------------------------------------------------
// Bedrock client (lazily created; only when provider=bedrock)
// ----------------------------------------------------------------------------
let _brt: BedrockRuntimeClient | null = null;
function brt(): BedrockRuntimeClient {
  if (!_brt) _brt = new BedrockRuntimeClient({ region: env.aws.region });
  return _brt;
}

async function invokeJson(modelId: string, body: unknown): Promise<any> {
  const out = await brt().send(
    new InvokeModelCommand({
      modelId,
      contentType: "application/json",
      accept: "application/json",
      body: JSON.stringify(body),
    }),
  );
  return JSON.parse(new TextDecoder().decode(out.body));
}

/** Robust JSON extraction — tolerates code fences and surrounding prose. */
export function extractJson<T>(text: string): T | null {
  if (!text) return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.search(/[[{]/);
  if (start === -1) return null;
  const open = candidate[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  for (let i = start; i < candidate.length; i++) {
    if (candidate[i] === open) depth++;
    else if (candidate[i] === close) {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(candidate.slice(start, i + 1)) as T;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/**
 * Invoke the configured text LLM. Supports both Amazon Nova (first-party, the
 * default) and Anthropic Claude (Marketplace) request/response shapes, chosen by
 * the model id, so the same prompts work regardless of which is configured.
 */
async function llm(prompt: string, maxTokens = 1500): Promise<string> {
  const modelId = env.ai.textModelId;
  const isNovaText = /nova-(lite|micro|pro|premier)/.test(modelId);
  if (isNovaText) {
    const res = await invokeJson(modelId, {
      messages: [{ role: "user", content: [{ text: prompt }] }],
      inferenceConfig: { maxTokens, temperature: 0 },
    });
    return res?.output?.message?.content?.[0]?.text ?? "";
  }
  const res = await invokeJson(modelId, {
    anthropic_version: "bedrock-2023-05-31",
    max_tokens: maxTokens,
    temperature: 0,
    messages: [{ role: "user", content: [{ type: "text", text: prompt }] }],
  });
  return res?.content?.[0]?.text ?? "";
}

async function mapLimit<I, O>(items: I[], limit: number, fn: (x: I, i: number) => Promise<O>): Promise<O[]> {
  const out: O[] = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

// ----------------------------------------------------------------------------
// Embeddings
// ----------------------------------------------------------------------------
function fnv1a(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic feature-hashed embedding. Shared vocabulary -> higher cosine. */
function mockEmbed(text: string, dim: number): number[] {
  const v = new Array<number>(dim).fill(0);
  const toks = (text.toLowerCase().match(/[a-z']{2,}/g) ?? []).slice(0, 400);
  for (const t of toks) {
    const h = fnv1a(t);
    const sign = (h >>> 31) & 1 ? -1 : 1;
    v[h % dim] += sign;
    v[fnv1a(t + "") % dim] += sign * 0.6;
  }
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / norm);
}

export async function embed(text: string): Promise<number[]> {
  if (aiIsMock()) return mockEmbed(text, env.ai.embedDim);
  const res = await invokeJson(env.ai.embedModelId, {
    inputText: text.slice(0, 8000),
    dimensions: env.ai.embedDim,
    normalize: true,
  });
  return res.embedding as number[];
}

export async function embedBatch(texts: string[]): Promise<number[][]> {
  if (aiIsMock()) return texts.map((t) => mockEmbed(t, env.ai.embedDim));
  return mapLimit(texts, 4, (t) => embed(t));
}

// ----------------------------------------------------------------------------
// Emotion analysis (the "emotional digital twin")
// ----------------------------------------------------------------------------
const LEXICON: Record<string, { v: number; a: number; label: string; tags?: string[] }> = {
  death: { v: -0.9, a: 0.7, label: "grief", tags: ["death"] },
  died: { v: -0.9, a: 0.7, label: "grief", tags: ["death"] },
  dead: { v: -0.85, a: 0.6, label: "grief", tags: ["death"] },
  funeral: { v: -0.8, a: 0.4, label: "grief", tags: ["death"] },
  grief: { v: -0.8, a: 0.5, label: "grief" },
  cry: { v: -0.7, a: 0.5, label: "sorrow" },
  tears: { v: -0.7, a: 0.5, label: "sorrow" },
  loss: { v: -0.7, a: 0.4, label: "sorrow" },
  blood: { v: -0.7, a: 0.85, label: "fear", tags: ["violence"] },
  gun: { v: -0.6, a: 0.9, label: "fear", tags: ["violence"] },
  fight: { v: -0.5, a: 0.9, label: "anger", tags: ["violence"] },
  scream: { v: -0.6, a: 0.95, label: "fear" },
  fear: { v: -0.6, a: 0.8, label: "fear" },
  afraid: { v: -0.6, a: 0.7, label: "fear" },
  angry: { v: -0.6, a: 0.8, label: "anger" },
  rage: { v: -0.7, a: 0.95, label: "anger" },
  explosion: { v: -0.4, a: 0.95, label: "tension", tags: ["violence"] },
  chase: { v: -0.2, a: 0.9, label: "tension" },
  run: { v: -0.1, a: 0.8, label: "tension" },
  love: { v: 0.8, a: 0.5, label: "tenderness" },
  kiss: { v: 0.8, a: 0.6, label: "romance", tags: ["intimacy"] },
  laugh: { v: 0.8, a: 0.6, label: "joy" },
  laughed: { v: 0.8, a: 0.6, label: "joy" },
  smile: { v: 0.7, a: 0.4, label: "joy" },
  joy: { v: 0.9, a: 0.6, label: "joy" },
  happy: { v: 0.8, a: 0.5, label: "joy" },
  celebrate: { v: 0.85, a: 0.7, label: "joy" },
  win: { v: 0.7, a: 0.6, label: "triumph" },
  hope: { v: 0.6, a: 0.4, label: "hope" },
  hopeful: { v: 0.6, a: 0.4, label: "hope" },
  calm: { v: 0.3, a: 0.1, label: "calm" },
  quiet: { v: 0.1, a: 0.15, label: "calm" },
  peaceful: { v: 0.5, a: 0.15, label: "calm" },
  morning: { v: 0.3, a: 0.3, label: "calm" },
  coffee: { v: 0.4, a: 0.3, label: "calm" },
  home: { v: 0.4, a: 0.25, label: "warmth" },
  family: { v: 0.6, a: 0.4, label: "warmth" },
};

function mockAnalyze(text: string): EmotionAnalysis {
  const toks = text.toLowerCase().match(/[a-z']{2,}/g) ?? [];
  let v = 0;
  let a = 0.25;
  let n = 0;
  const labels: Record<string, number> = {};
  const tags = new Set<string>();
  for (const t of toks) {
    const e = LEXICON[t];
    if (!e) continue;
    v += e.v;
    a = Math.max(a, e.a);
    n++;
    labels[e.label] = (labels[e.label] ?? 0) + 1;
    (e.tags ?? []).forEach((x) => tags.add(x));
  }
  const valence = n ? Math.max(-1, Math.min(1, v / n)) : 0;
  const arousal = Math.max(0, Math.min(1, a));
  const label = Object.entries(labels).sort((x, y) => y[1] - x[1])[0]?.[0] ?? "neutral";
  const descriptor = `${label} scene, ${valence < -0.2 ? "negative" : valence > 0.2 ? "positive" : "neutral"} tone, ${arousal > 0.66 ? "high" : arousal > 0.33 ? "medium" : "low"} intensity`;
  return { valence, arousal, emotion_label: label, descriptor, safety_tags: [...tags] };
}

const ANALYSIS_SCHEMA = `Return ONLY a JSON array. Each element corresponds to the scene at the same index and has:
{"valence": number in [-1,1], "arousal": number in [0,1], "emotion_label": one lowercase word (e.g. grief, joy, tension, calm, fear, romance, hope, anger, warmth, neutral), "descriptor": a 6-12 word emotional summary, "safety_tags": array of any of ["death","violence","sex","intimacy","drugs","slur","disturbing"] that apply (empty if none)}.`;

export async function analyzeScenes(texts: string[]): Promise<EmotionAnalysis[]> {
  if (aiIsMock()) return texts.map(mockAnalyze);
  const CHUNK = 8;
  const results: EmotionAnalysis[] = [];
  for (let i = 0; i < texts.length; i += CHUNK) {
    const chunk = texts.slice(i, i + CHUNK);
    const prompt = `You are an affective-computing model labelling scenes from a film script for emotional tone. ${ANALYSIS_SCHEMA}\n\nScenes:\n${chunk
      .map((t, j) => `[${j}] ${t.replace(/\s+/g, " ").slice(0, 900)}`)
      .join("\n\n")}`;
    let parsed: EmotionAnalysis[] | null = null;
    try {
      const raw = await llm(prompt, 2000);
      parsed = extractJson<EmotionAnalysis[]>(raw);
    } catch {
      parsed = null;
    }
    for (let j = 0; j < chunk.length; j++) {
      const p = parsed?.[j];
      results.push(
        p
          ? {
              valence: clamp(num(p.valence, 0), -1, 1),
              arousal: clamp(num(p.arousal, 0.3), 0, 1),
              emotion_label: String(p.emotion_label ?? "neutral").toLowerCase(),
              descriptor: String(p.descriptor ?? ""),
              safety_tags: Array.isArray(p.safety_tags) ? p.safety_tags.map(String) : [],
            }
          : mockAnalyze(chunk[j]),
      );
    }
  }
  return results;
}

// ----------------------------------------------------------------------------
// Archetype + copyright-safe creative generation
// ----------------------------------------------------------------------------
export interface CreativeBrief {
  advertiser: string;
  topic: string;
  targetTone: string; // e.g. "warm, hopeful, reflective"
  sceneContext?: string; // optional: an example scene to abstract an archetype from
}

export interface GeneratedCreative {
  archetype: string;
  emotion_label: string;
  descriptor: string;
  headline: string;
  script: string;
  storyboard: StoryboardShot[];
  safety_tags: string[];
}

function mockCreative(brief: CreativeBrief): GeneratedCreative {
  const tone = brief.targetTone || "warm, reassuring";
  const label = tone.split(/[,\s]+/)[0]?.toLowerCase() || "warm";
  return {
    archetype: "grounded everyperson, quiet confidence, mid-30s, dry warmth",
    emotion_label: label,
    descriptor: `${tone} tone for ${brief.topic}`,
    headline: `${brief.advertiser}: ${brief.topic} that meets you where you are`,
    script: `A familiar voice. A small moment that turns. ${brief.advertiser} brings ${brief.topic} into the everyday — no spectacle, just something that fits. Because the best things arrive quietly.`,
    storyboard: [
      { shot: "Soft interior, natural light, a person mid-routine", vo: "Some moments don't ask for much." },
      { shot: "Close on hands, the product used without fanfare", vo: `Just ${brief.topic}, where you already are.` },
      { shot: "Pull back, a small genuine smile, logo fades in", vo: `${brief.advertiser}.` },
    ],
    safety_tags: [],
  };
}

export async function generateCreative(brief: CreativeBrief): Promise<GeneratedCreative> {
  if (aiIsMock()) return mockCreative(brief);
  const prompt = `You are an award-winning ad creative director writing a short, emotionally-congruent ad.
COPYRIGHT RULE: You may be given a scene from a film for emotional context only. NEVER reference its characters, names, plot or IP. Instead abstract a reusable CHARACTER ARCHETYPE (role, temperament, rough age, manner) and condition the ad on that archetype plus the requested tone.

Advertiser: ${brief.advertiser}
Product / topic: ${brief.topic}
Target emotional tone: ${brief.targetTone}
${brief.sceneContext ? `Scene for emotional context only (do NOT reference it):\n"""${brief.sceneContext.slice(0, 800)}"""` : ""}

Return ONLY JSON:
{"archetype": "short archetype description, no IP", "emotion_label": "one lowercase word", "descriptor": "6-12 word emotional summary of the ad", "headline": "<=12 words", "script": "30-second voiceover, 3-4 sentences", "storyboard": [{"shot":"...","vo":"..."}], "safety_tags": []}`;
  let g: GeneratedCreative | null = null;
  try {
    g = extractJson<GeneratedCreative>(await llm(prompt, 1500));
  } catch {
    g = null;
  }
  if (!g) return mockCreative(brief);
  return {
    archetype: String(g.archetype ?? ""),
    emotion_label: String(g.emotion_label ?? "neutral").toLowerCase(),
    descriptor: String(g.descriptor ?? brief.targetTone),
    headline: String(g.headline ?? ""),
    script: String(g.script ?? ""),
    storyboard: Array.isArray(g.storyboard) ? g.storyboard.slice(0, 6) : [],
    safety_tags: Array.isArray(g.safety_tags) ? g.safety_tags.map(String) : [],
  };
}

// ----------------------------------------------------------------------------
// Ad Studio: a shot-by-shot, editable ad script sized to the requested duration
// ----------------------------------------------------------------------------
export interface AdScriptBrief {
  topic: string;
  targetTone: string;
  sceneContext?: string; // emotional context of the chosen slot (no IP referenced)
  characters?: string[]; // labels for uploaded character images
}

/** One 6s shot per entry. shotCount = round(duration/6), clamped to Nova Reel's 2..20. */
export function shotCountFor(durationS: number): number {
  return Math.max(2, Math.min(20, Math.round(durationS / 6)));
}

function mockAdScript(brief: AdScriptBrief, shots: number): AdScript {
  const tone = brief.targetTone || "warm, hopeful";
  const cast = brief.characters?.length ? brief.characters : ["a grounded everyperson"];
  const out: AdScript["shots"] = [];
  for (let i = 0; i < shots; i++) {
    const who = cast[i % cast.length];
    out.push({
      text:
        i === shots - 1
          ? `Product hero shot, soft light, ${tone} mood, ${who} smiling gently, brand wordmark fades in.`
          : `${tone} cinematic shot ${i + 1}: ${who} in an everyday moment connected to ${brief.topic}.`,
      vo:
        i === 0
          ? `Some moments ask for ${brief.topic}.`
          : i === shots - 1
          ? `Made for the way you live.`
          : `A small, real moment — ${brief.topic}, where you already are.`,
      seconds: 6,
    });
  }
  return { headline: `${brief.topic}, that meets you where you are`, shots: out };
}

export async function generateAdScript(brief: AdScriptBrief, durationS: number): Promise<AdScript> {
  const shots = shotCountFor(durationS);
  if (aiIsMock()) return mockAdScript(brief, shots);

  const prompt = `You are an award-winning ad director writing a storyboard for a ${durationS}-second advertisement that will be turned into a video by a text-to-video model. Produce EXACTLY ${shots} shots, each 6 seconds.
COPYRIGHT RULE: condition on reusable character ARCHETYPES and the requested tone. Never reference any film's characters, names, plot or IP.

Advertiser topic: ${brief.topic}
Target emotional tone: ${brief.targetTone}
${brief.characters?.length ? `Characters available (use as archetypes, in order): ${brief.characters.join(", ")}` : ""}
${brief.sceneContext ? `Emotional context of the placement (for tone only, do NOT reference it): ${brief.sceneContext.slice(0, 400)}` : ""}

Each shot's "text" is a vivid visual prompt for the video model (camera, subject, lighting, action, mood) in <= 40 words, no on-screen text or logos described as readable. "vo" is the spoken voiceover line for that shot.

Return ONLY JSON:
{"headline":"<=12 words","shots":[{"text":"visual prompt","vo":"voiceover line","seconds":6}]}`;

  let g: AdScript | null = null;
  try {
    const raw = await llm(prompt, 2000);
    if (process.env.DEBUG_AI) console.error("[adscript raw]", raw.slice(0, 400));
    g = extractJson<AdScript>(raw);
  } catch (e) {
    if (process.env.DEBUG_AI) console.error("[adscript error]", e);
    g = null;
  }
  if (!g || !Array.isArray(g.shots) || g.shots.length === 0) return mockAdScript(brief, shots);
  // Normalise to the exact shot count.
  const norm = g.shots.slice(0, shots).map((s) => ({
    text: String(s.text ?? "").slice(0, 512),
    vo: String(s.vo ?? ""),
    seconds: 6,
  }));
  while (norm.length < shots) norm.push(mockAdScript(brief, shots).shots[norm.length]);
  return { headline: String(g.headline ?? brief.topic), shots: norm };
}

// ----------------------------------------------------------------------------
// Vision: understand an uploaded character photo (Nova Lite is multimodal) so we
// can re-create a good-looking character from text — the upload itself can be low
// quality and is never used as a literal video frame.
// ----------------------------------------------------------------------------
export interface CharacterImageInput {
  label: string;
  base64: string; // data URL or raw base64
  format: "jpeg" | "png";
}

async function novaVision(imageBase64: string, format: string, prompt: string, maxTokens = 220): Promise<string> {
  const bytes = imageBase64.includes(",") ? imageBase64.slice(imageBase64.indexOf(",") + 1) : imageBase64;
  const res = await invokeJson(env.ai.textModelId, {
    messages: [
      {
        role: "user",
        content: [
          { image: { format: format === "png" ? "png" : "jpeg", source: { bytes } } },
          { text: prompt },
        ],
      },
    ],
    inferenceConfig: { maxTokens, temperature: 0.2 },
  });
  return res?.output?.message?.content?.[0]?.text ?? "";
}

export async function describeCharacters(images: CharacterImageInput[]): Promise<string[]> {
  if (!images.length) return [];
  if (aiIsMock()) return images.map((im) => `a distinctive ${im.label || "character"}, warm and cinematic`);
  const prompt =
    "You are a casting director. Describe ONLY this character's visual appearance so an artist could re-create them: approximate age, build, hair, notable features, clothing style, overall vibe. One vivid sentence, no names, no background, max 30 words.";
  return mapLimit(images, 3, async (im) => {
    try {
      const d = (await novaVision(im.base64, im.format, prompt)).trim();
      return d || `a ${im.label} character`;
    } catch {
      return `a ${im.label || "person"} character`;
    }
  });
}

// ----------------------------------------------------------------------------
// Poster image (Nova Canvas, or a generated SVG in mock mode)
// ----------------------------------------------------------------------------
export async function generatePoster(headline: string, tone: string): Promise<string | null> {
  if (!env.ai.enableImageGen) return null;
  if (aiIsMock()) return svgPoster(headline, tone);
  try {
    const res = await invokeJson(env.ai.imageModelId, {
      taskType: "TEXT_IMAGE",
      textToImageParams: {
        text: `Cinematic, emotionally ${tone} advertising key art, soft light, premium, no text. ${headline}`,
      },
      imageGenerationConfig: { numberOfImages: 1, width: 1024, height: 576, cfgScale: 7 },
    });
    const b64 = res?.images?.[0];
    return b64 ? `data:image/png;base64,${b64}` : svgPoster(headline, tone);
  } catch {
    return svgPoster(headline, tone);
  }
}

function svgPoster(headline: string, tone: string): string {
  const seed = fnv1a(headline + tone);
  const h1 = seed % 360;
  const h2 = (h1 + 40) % 360;
  const safe = headline.replace(/[<&>]/g, "").slice(0, 60);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="576" viewBox="0 0 1024 576">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="hsl(${h1} 70% 22%)"/>
      <stop offset="1" stop-color="hsl(${h2} 65% 14%)"/>
    </linearGradient>
    <radialGradient id="r" cx="0.3" cy="0.3" r="0.8">
      <stop offset="0" stop-color="hsl(${h1} 90% 60%)" stop-opacity="0.5"/>
      <stop offset="1" stop-color="hsl(${h1} 90% 60%)" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1024" height="576" fill="url(#g)"/>
  <rect width="1024" height="576" fill="url(#r)"/>
  <text x="64" y="300" font-family="Georgia, serif" font-size="54" fill="white" opacity="0.95">${safe}</text>
  <text x="64" y="356" font-family="Georgia, serif" font-size="22" fill="white" opacity="0.6">${tone}</text>
</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

// ----------------------------------------------------------------------------
function num(x: unknown, d: number): number {
  const n = Number(x);
  return Number.isFinite(n) ? n : d;
}
function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x));
}
