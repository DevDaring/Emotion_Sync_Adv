/** Typed persistence helpers. All SQL lives here; routes/engine call functions. */
import { query, queryOne, exec, vecLiteral, asStringArray, asJson } from "./db";
import type { Title, Scene, AdCreative, StoryboardShot } from "./types";

/** Format a string[] as a Postgres array literal: {"a","b"}. */
function pgTextArray(arr: string[]): string {
  if (!arr.length) return "{}";
  return "{" + arr.map((s) => `"${s.replace(/(["\\])/g, "\\$1")}"`).join(",") + "}";
}

// ---------------------------------------------------------------------------
// Titles
// ---------------------------------------------------------------------------
export async function createTitle(name: string, kind = "film"): Promise<string> {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO titles (name, kind) VALUES (:name, :kind) RETURNING id`,
    { name, kind },
  );
  return row!.id;
}

export async function setTitleStats(id: string, totalScenes: number, durationS: number): Promise<void> {
  await query(
    `UPDATE titles SET total_scenes = :n, duration_s = :d WHERE id = :id::uuid`,
    { n: totalScenes, d: durationS, id },
  );
}

export async function listTitles(): Promise<Title[]> {
  return query<Title>(
    `SELECT id, name, kind, total_scenes, duration_s, created_at
     FROM titles ORDER BY created_at DESC`,
  );
}

export async function getTitle(id: string): Promise<Title | null> {
  return queryOne<Title>(
    `SELECT id, name, kind, total_scenes, duration_s, created_at FROM titles WHERE id = :id::uuid`,
    { id },
  );
}

// ---------------------------------------------------------------------------
// Scenes
// ---------------------------------------------------------------------------
export interface SceneInput {
  idx: number;
  start_ts: number;
  end_ts: number;
  text: string;
  valence: number;
  arousal: number;
  emotion_label: string;
  descriptor: string;
  safety_tags: string[];
  emotion_vec: number[];
  is_break: boolean;
  break_strength: number;
}

export async function insertScene(titleId: string, s: SceneInput): Promise<void> {
  await query(
    `INSERT INTO scenes
       (title_id, idx, start_ts, end_ts, text, valence, arousal, emotion_label,
        descriptor, safety_tags, emotion_vec, is_break, break_strength)
     VALUES
       (:title_id::uuid, :idx, :start_ts, :end_ts, :text, :valence, :arousal, :emotion_label,
        :descriptor, :safety_tags::text[], :emotion_vec::vector, :is_break, :break_strength)`,
    {
      title_id: titleId,
      idx: s.idx,
      start_ts: s.start_ts,
      end_ts: s.end_ts,
      text: s.text,
      valence: s.valence,
      arousal: s.arousal,
      emotion_label: s.emotion_label,
      descriptor: s.descriptor,
      safety_tags: pgTextArray(s.safety_tags),
      emotion_vec: vecLiteral(s.emotion_vec),
      is_break: s.is_break,
      break_strength: s.break_strength,
    },
  );
}

function mapScene(r: Record<string, unknown>): Scene {
  return {
    id: String(r.id),
    title_id: String(r.title_id),
    idx: Number(r.idx),
    start_ts: Number(r.start_ts),
    end_ts: Number(r.end_ts),
    text: String(r.text),
    valence: Number(r.valence),
    arousal: Number(r.arousal),
    emotion_label: String(r.emotion_label),
    descriptor: String(r.descriptor ?? ""),
    safety_tags: asStringArray(r.safety_tags),
    is_break: r.is_break === true || r.is_break === "true" || r.is_break === "t",
    break_strength: Number(r.break_strength),
  };
}

export async function getScenes(titleId: string): Promise<Scene[]> {
  const rows = await query(
    `SELECT id, title_id, idx, start_ts, end_ts, text, valence, arousal,
            emotion_label, descriptor, safety_tags, is_break, break_strength
     FROM scenes WHERE title_id = :id::uuid ORDER BY idx ASC`,
    { id: titleId },
  );
  return rows.map(mapScene);
}

// ---------------------------------------------------------------------------
// Ad creatives
// ---------------------------------------------------------------------------
export interface CreativeInput {
  advertiser: string;
  topic: string;
  archetype: string;
  emotion_label: string;
  descriptor: string;
  headline: string;
  script: string;
  storyboard: StoryboardShot[];
  asset_url: string | null;
  bid_cpm: number;
  safety_tags: string[];
  emotion_vec: number[];
}

export async function insertCreative(c: CreativeInput): Promise<string> {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO ad_creatives
       (advertiser, topic, archetype, emotion_label, descriptor, headline, script,
        storyboard, asset_url, bid_cpm, safety_tags, emotion_vec)
     VALUES
       (:advertiser, :topic, :archetype, :emotion_label, :descriptor, :headline, :script,
        :storyboard::jsonb, :asset_url, :bid_cpm, :safety_tags::text[], :emotion_vec::vector)
     RETURNING id`,
    {
      advertiser: c.advertiser,
      topic: c.topic,
      archetype: c.archetype,
      emotion_label: c.emotion_label,
      descriptor: c.descriptor,
      headline: c.headline,
      script: c.script,
      storyboard: JSON.stringify(c.storyboard ?? []),
      asset_url: c.asset_url,
      bid_cpm: c.bid_cpm,
      safety_tags: pgTextArray(c.safety_tags),
      emotion_vec: vecLiteral(c.emotion_vec),
    },
  );
  return row!.id;
}

function mapCreative(r: Record<string, unknown>): AdCreative {
  return {
    id: String(r.id),
    advertiser: String(r.advertiser),
    topic: String(r.topic),
    archetype: String(r.archetype ?? ""),
    emotion_label: String(r.emotion_label),
    descriptor: String(r.descriptor ?? ""),
    headline: String(r.headline ?? ""),
    script: String(r.script ?? ""),
    storyboard: asJson<StoryboardShot[]>(r.storyboard, []),
    asset_url: r.asset_url ? String(r.asset_url) : null,
    bid_cpm: Number(r.bid_cpm),
    safety_tags: asStringArray(r.safety_tags),
    created_at: r.created_at ? String(r.created_at) : undefined,
  };
}

export async function listCreatives(): Promise<AdCreative[]> {
  const rows = await query(
    `SELECT id, advertiser, topic, archetype, emotion_label, descriptor, headline,
            script, storyboard, asset_url, bid_cpm, safety_tags, created_at
     FROM ad_creatives ORDER BY created_at DESC`,
  );
  return rows.map(mapCreative);
}

export async function getCreative(id: string): Promise<AdCreative | null> {
  const r = await queryOne(
    `SELECT id, advertiser, topic, archetype, emotion_label, descriptor, headline,
            script, storyboard, asset_url, bid_cpm, safety_tags, created_at
     FROM ad_creatives WHERE id = :id::uuid`,
    { id },
  );
  return r ? mapCreative(r) : null;
}

/** The creative's emotion vector, fetched as a pgvector literal string. */
export async function getCreativeVec(id: string): Promise<string | null> {
  const r = await queryOne<{ v: string }>(
    `SELECT emotion_vec::text AS v FROM ad_creatives WHERE id = :id::uuid`,
    { id },
  );
  return r?.v ?? null;
}

// ---------------------------------------------------------------------------
// Insertion plans
// ---------------------------------------------------------------------------
export async function savePlan(p: {
  title_id: string;
  scene_id: string;
  creative_id: string;
  receptivity_score: number;
  congruence_score: number;
  break_strength: number;
  adjacency_ok: boolean;
  rationale: unknown;
}): Promise<void> {
  await query(
    `INSERT INTO insertion_plans
       (title_id, scene_id, creative_id, receptivity_score, congruence_score,
        break_strength, adjacency_ok, rationale)
     VALUES
       (:title_id::uuid, :scene_id::uuid, :creative_id::uuid, :receptivity_score, :congruence_score,
        :break_strength, :adjacency_ok, :rationale::jsonb)`,
    {
      title_id: p.title_id,
      scene_id: p.scene_id,
      creative_id: p.creative_id,
      receptivity_score: p.receptivity_score,
      congruence_score: p.congruence_score,
      break_strength: p.break_strength,
      adjacency_ok: p.adjacency_ok,
      rationale: JSON.stringify(p.rationale ?? {}),
    },
  );
}

// ---------------------------------------------------------------------------
// Ad Studio render jobs
// ---------------------------------------------------------------------------
export interface RenderRow {
  id: string;
  title_id: string | null;
  scene_id: string | null;
  topic: string;
  duration_s: number;
  status: string;
  invocation_arn: string | null;
  output_uri: string | null;
  audio_uri: string | null;
  mux_job_id: string | null;
  final_uri: string | null;
  error: string | null;
}

export async function insertRender(r: {
  title_id: string | null;
  scene_id: string | null;
  topic: string;
  target_tone: string;
  duration_s: number;
  mode: string;
  shots: unknown;
  status: string;
  invocation_arn: string | null;
  output_uri: string | null;
  audio_uri: string | null;
}): Promise<string> {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO ad_renders
       (title_id, scene_id, topic, target_tone, duration_s, mode, shots, status, invocation_arn, output_uri, audio_uri)
     VALUES
       (:title_id::uuid, :scene_id::uuid, :topic, :target_tone, :duration_s, :mode,
        :shots::jsonb, :status, :invocation_arn, :output_uri, :audio_uri)
     RETURNING id`,
    {
      title_id: r.title_id,
      scene_id: r.scene_id,
      topic: r.topic,
      target_tone: r.target_tone,
      duration_s: r.duration_s,
      mode: r.mode,
      shots: JSON.stringify(r.shots ?? []),
      status: r.status,
      invocation_arn: r.invocation_arn,
      output_uri: r.output_uri,
      audio_uri: r.audio_uri,
    },
  );
  return row!.id;
}

export async function getRenderRow(id: string): Promise<RenderRow | null> {
  return queryOne<RenderRow>(
    `SELECT id, title_id, scene_id, topic, duration_s, status, invocation_arn,
            output_uri, audio_uri, mux_job_id, final_uri, error
     FROM ad_renders WHERE id = :id::uuid`,
    { id },
  );
}

export async function updateRenderMux(
  id: string,
  patch: { mux_job_id?: string | null; final_uri?: string | null; status?: string | null },
): Promise<void> {
  await query(
    `UPDATE ad_renders
        SET mux_job_id = COALESCE(:mux_job_id, mux_job_id),
            final_uri  = COALESCE(:final_uri, final_uri),
            status     = COALESCE(:status, status),
            updated_at = now()
      WHERE id = :id::uuid`,
    {
      id,
      mux_job_id: patch.mux_job_id ?? null,
      final_uri: patch.final_uri ?? null,
      status: patch.status ?? null,
    },
  );
}

export async function updateRenderStatus(
  id: string,
  patch: { status: string; output_uri?: string | null; error?: string | null },
): Promise<void> {
  await query(
    `UPDATE ad_renders
        SET status = :status,
            output_uri = COALESCE(:output_uri, output_uri),
            error = :error,
            updated_at = now()
      WHERE id = :id::uuid`,
    {
      id,
      status: patch.status,
      output_uri: patch.output_uri ?? null,
      error: patch.error ?? null,
    },
  );
}

export { exec };
