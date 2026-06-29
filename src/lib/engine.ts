/**
 * The Resonance Engine.
 *
 *  - ingestScript: builds the emotional digital twin (segment -> analyse ->
 *    embed -> detect narrative seams) and stores it as a vector time-series.
 *  - findSlots / planBest: the pgvector decisioning query plus the brand-safety
 *    adjacency guard. This is the eight-line pitch made real.
 *  - optimiseYield: the killer feature. Global, safety-constrained allocation of
 *    many advertisers across many slots, compared against a naive baseline.
 */
import { query, vecLiteral } from "./db";
import { env } from "./env";
import { segment } from "./segment";
import {
  analyzeScenes,
  embed,
  embedBatch,
  generateCreative,
  generatePoster,
  generateAdScript,
  describeCharacters,
} from "./ai";
import type { CreativeBrief, CharacterImageInput } from "./ai";
import {
  createTitle,
  setTitleStats,
  insertScene,
  getScenes,
  getCreative,
  getCreativeVec,
  insertCreative,
  savePlan,
} from "./repo";
import type {
  Scene,
  SlotCandidate,
  Allocation,
  YieldResult,
  AdCreative,
  AdSlot,
  AdScript,
} from "./types";

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}

// ---------------------------------------------------------------------------
// Ingest: build the emotional digital twin
// ---------------------------------------------------------------------------
export interface IngestResult {
  titleId: string;
  sceneCount: number;
  durationS: number;
}

export async function ingestScript(name: string, raw: string, kind = "film"): Promise<IngestResult> {
  const raws = segment(raw);
  if (raws.length === 0) throw new Error("Script produced no scenes");

  const analyses = await analyzeScenes(raws.map((r) => r.text));
  const embedInputs = raws.map(
    (r, i) => `${analyses[i].descriptor}. ${analyses[i].emotion_label}. ${r.text}`.slice(0, 4000),
  );
  const vectors = await embedBatch(embedInputs);

  // Narrative seam strength = emotional discontinuity to the next scene, biased
  // toward calmer scenes (you break *after* a lull, never mid-climax).
  const n = raws.length;
  const discont = new Array<number>(n).fill(0);
  for (let i = 0; i < n - 1; i++) {
    discont[i] = (1 - cosine(vectors[i], vectors[i + 1])) / 2; // 0..1
  }
  const maxD = Math.max(0.0001, ...discont);

  const titleId = await createTitle(name, kind);

  for (let i = 0; i < n; i++) {
    const a = analyses[i];
    const calmness = 1 - a.arousal;
    const normD = discont[i] / maxD;
    let breakStrength = 0.5 * normD + 0.35 * calmness + 0.15 * (i > 0 && i < n - 1 ? 1 : 0);
    breakStrength = Math.max(0, Math.min(1, breakStrength));
    const isBreak =
      i > 0 &&
      i < n - 1 &&
      a.arousal < env.tuning.peakArousal &&
      breakStrength >= 0.4;

    await insertScene(titleId, {
      idx: i,
      start_ts: raws[i].start_ts,
      end_ts: raws[i].end_ts,
      text: raws[i].text.slice(0, 4000),
      valence: a.valence,
      arousal: a.arousal,
      emotion_label: a.emotion_label,
      descriptor: a.descriptor,
      safety_tags: a.safety_tags,
      emotion_vec: vectors[i],
      is_break: isBreak,
      break_strength: breakStrength,
    });
  }

  const durationS = raws[n - 1].end_ts;
  await setTitleStats(titleId, n, durationS);
  return { titleId, sceneCount: n, durationS };
}

// ---------------------------------------------------------------------------
// Creative ingestion
// ---------------------------------------------------------------------------
export async function createCreativeFromBrief(
  brief: CreativeBrief & { bid_cpm?: number },
): Promise<AdCreative> {
  const g = await generateCreative(brief);
  const vec = await embed(`${g.descriptor}. ${g.emotion_label}. tone: ${brief.targetTone}. ${g.archetype}`);
  const poster = await generatePoster(g.headline || brief.topic, brief.targetTone);
  const id = await insertCreative({
    advertiser: brief.advertiser,
    topic: brief.topic,
    archetype: g.archetype,
    emotion_label: g.emotion_label,
    descriptor: g.descriptor,
    headline: g.headline,
    script: g.script,
    storyboard: g.storyboard,
    asset_url: poster,
    bid_cpm: brief.bid_cpm ?? 10,
    safety_tags: g.safety_tags,
    emotion_vec: vec,
  });
  const created = await getCreative(id);
  if (!created) throw new Error("Creative not found after insert");
  return created;
}

// ---------------------------------------------------------------------------
// The resonance query + brand-safety adjacency guard
// ---------------------------------------------------------------------------
interface SlotRow {
  scene_id: string;
  idx: number;
  start_ts: number;
  end_ts: number;
  emotion_label: string;
  valence: number;
  arousal: number;
  congruence: number;
  break_strength: number;
  adjacency_ok: boolean;
}

const SLOT_SQL = `
SELECT s.id AS scene_id, s.idx, s.start_ts, s.end_ts, s.emotion_label,
       s.valence, s.arousal,
       1 - (s.emotion_vec <=> :ad_vec::vector) AS congruence,
       s.break_strength,
       NOT EXISTS (
         SELECT 1 FROM scenes n
         WHERE n.title_id = s.title_id
           AND n.idx BETWEEN s.idx - :win AND s.idx + :win
           AND ( n.valence <= :negv
                 OR n.arousal >= :peak
                 OR n.safety_tags && ARRAY['death','violence','disturbing']::text[] )
       ) AS adjacency_ok
FROM scenes s
WHERE s.title_id = :tid::uuid AND s.is_break
ORDER BY (1 - (s.emotion_vec <=> :ad_vec::vector)) * :cw + s.break_strength * :bw DESC
`;

async function scoredSlots(titleId: string, adVec: string): Promise<SlotRow[]> {
  const rows = await query<Record<string, unknown>>(SLOT_SQL, {
    ad_vec: adVec,
    tid: titleId,
    win: env.tuning.adjacencyWindow,
    negv: env.tuning.negativeValence,
    peak: env.tuning.peakArousal,
    cw: env.tuning.congruenceWeight,
    bw: env.tuning.breakWeight,
  });
  return rows.map((r) => ({
    scene_id: String(r.scene_id),
    idx: Number(r.idx),
    start_ts: Number(r.start_ts),
    end_ts: Number(r.end_ts),
    emotion_label: String(r.emotion_label),
    valence: Number(r.valence),
    arousal: Number(r.arousal),
    congruence: Number(r.congruence),
    break_strength: Number(r.break_strength),
    adjacency_ok: r.adjacency_ok === true || r.adjacency_ok === "true" || r.adjacency_ok === "t",
  }));
}

function fmtTs(s: number): string {
  const m = Math.floor(s / 60);
  const sec = String(s % 60).padStart(2, "0");
  return `${m}:${sec}`;
}

/** Name the worst offending neighbour within the safety window, if any. */
function offendingNeighbour(scenes: Scene[], idx: number): Scene | null {
  const win = env.tuning.adjacencyWindow;
  let worst: Scene | null = null;
  for (const s of scenes) {
    if (s.idx < idx - win || s.idx > idx + win) continue;
    const bad =
      s.valence <= env.tuning.negativeValence ||
      s.arousal >= env.tuning.peakArousal ||
      s.safety_tags.some((t) => ["death", "violence", "disturbing"].includes(t));
    if (!bad) continue;
    if (!worst || s.valence < worst.valence) worst = s;
  }
  return worst;
}

export async function findSlots(
  titleId: string,
  creativeId: string,
  limit = 8,
): Promise<{ creative: AdCreative; candidates: SlotCandidate[] }> {
  const creative = await getCreative(creativeId);
  if (!creative) throw new Error("Creative not found");
  const adVec = await getCreativeVec(creativeId);
  if (!adVec) throw new Error("Creative has no vector");

  const scenes = await getScenes(titleId);
  const rows = await scoredSlots(titleId, adVec);

  const candidates: SlotCandidate[] = rows.map((r) => {
    const receptivity = env.tuning.congruenceWeight * r.congruence + env.tuning.breakWeight * r.break_strength;
    let rationale: string;
    let blocked_reason: string | undefined;
    if (r.adjacency_ok) {
      rationale = `Congruent (${r.congruence.toFixed(2)}) with a ${r.emotion_label} seam at ${fmtTs(
        r.start_ts,
      )}; clean ${env.tuning.adjacencyWindow}-scene safety window.`;
    } else {
      const nb = offendingNeighbour(scenes, r.idx);
      blocked_reason = nb
        ? `Guard blocked: a ${nb.emotion_label} scene at ${fmtTs(nb.start_ts)} sits within ${env.tuning.adjacencyWindow} scenes.`
        : `Guard blocked: an unsafe scene sits within ${env.tuning.adjacencyWindow} scenes.`;
      rationale = blocked_reason;
    }
    return {
      scene_id: r.scene_id,
      idx: r.idx,
      start_ts: r.start_ts,
      end_ts: r.end_ts,
      emotion_label: r.emotion_label,
      valence: r.valence,
      arousal: r.arousal,
      congruence: r.congruence,
      break_strength: r.break_strength,
      receptivity,
      adjacency_ok: r.adjacency_ok,
      rationale,
      blocked_reason,
    };
  });

  return { creative, candidates: candidates.slice(0, limit) };
}

/** Find slots and persist the best safe placement as an insertion plan. */
export async function planBest(titleId: string, creativeId: string, limit = 8) {
  const { creative, candidates } = await findSlots(titleId, creativeId, limit);
  const best = candidates.find((c) => c.adjacency_ok);
  if (best) {
    await savePlan({
      title_id: titleId,
      scene_id: best.scene_id,
      creative_id: creativeId,
      receptivity_score: best.receptivity,
      congruence_score: best.congruence,
      break_strength: best.break_strength,
      adjacency_ok: true,
      rationale: { text: best.rationale, idx: best.idx, start_ts: best.start_ts },
    });
  }
  return { creative, candidates, best: best ?? null };
}

// ---------------------------------------------------------------------------
// KILLER FEATURE: yield optimiser — global, safety-constrained allocation
// ---------------------------------------------------------------------------
export async function optimiseYield(titleId: string, creativeIds: string[]): Promise<YieldResult> {
  const creatives = (await Promise.all(creativeIds.map((id) => getCreative(id)))).filter(
    (c): c is AdCreative => !!c,
  );
  if (creatives.length === 0) throw new Error("No creatives selected");

  // Score every (creative, break-slot) pair once.
  const perCreative = await Promise.all(
    creatives.map(async (c) => {
      const vec = await getCreativeVec(c.id);
      const rows = vec ? await scoredSlots(titleId, vec) : [];
      return { creative: c, rows };
    }),
  );

  type Pair = {
    creative: AdCreative;
    row: SlotRow;
    receptivity: number;
    ev: number;
  };
  const pairs: Pair[] = [];
  for (const { creative, rows } of perCreative) {
    for (const row of rows) {
      const receptivity =
        env.tuning.congruenceWeight * row.congruence + env.tuning.breakWeight * row.break_strength;
      pairs.push({ creative, row, receptivity, ev: receptivity * creative.bid_cpm });
    }
  }

  // --- Optimised: greedy global allocation over SAFE pairs only ---
  const safePairs = pairs.filter((p) => p.row.adjacency_ok).sort((a, b) => b.ev - a.ev);
  const usedScene = new Set<string>();
  const usedCreative = new Set<string>();
  const allocations: Allocation[] = [];
  for (const p of safePairs) {
    if (usedScene.has(p.row.scene_id) || usedCreative.has(p.creative.id)) continue;
    usedScene.add(p.row.scene_id);
    usedCreative.add(p.creative.id);
    allocations.push({
      scene_id: p.row.scene_id,
      idx: p.row.idx,
      start_ts: p.row.start_ts,
      creative_id: p.creative.id,
      advertiser: p.creative.advertiser,
      topic: p.creative.topic,
      congruence: p.row.congruence,
      break_strength: p.row.break_strength,
      receptivity: p.receptivity,
      bid_cpm: p.creative.bid_cpm,
      expected_value: p.ev,
      rationale: `${p.creative.advertiser} -> ${p.creative.emotion_label} seam at ${fmtTs(
        p.row.start_ts,
      )} (congruence ${p.row.congruence.toFixed(2)}, EV $${p.ev.toFixed(2)} CPM).`,
    });
  }
  allocations.sort((a, b) => a.idx - b.idx);
  const optimisedYield = allocations.reduce((s, a) => s + a.expected_value, 0);

  // --- Naive baseline: each advertiser grabs its top slot by congruence only,
  //     ignoring break strength AND brand safety. Count the resulting violations.
  const naivePicks: { creative: AdCreative; row: SlotRow }[] = [];
  for (const { creative, rows } of perCreative) {
    const best = [...rows].sort((a, b) => b.congruence - a.congruence)[0];
    if (best) naivePicks.push({ creative, row: best });
  }
  const naiveYield = naivePicks.reduce(
    (s, p) =>
      s +
      (env.tuning.congruenceWeight * p.row.congruence + env.tuning.breakWeight * p.row.break_strength) *
        p.creative.bid_cpm,
    0,
  );
  const naiveViolations = naivePicks.filter((p) => !p.row.adjacency_ok).length;

  const upliftPct = naiveYield > 0 ? ((optimisedYield - naiveYield) / naiveYield) * 100 : 0;

  return { allocations, optimisedYield, naiveYield, naiveViolations, upliftPct };
}

// ---------------------------------------------------------------------------
// Ad Studio: best insertion point (mm:ss) + an editable, duration-sized script
// ---------------------------------------------------------------------------
export async function planAd(
  titleId: string,
  topic: string,
  targetTone: string,
  durationS: number,
  characterImages: CharacterImageInput[] = [],
): Promise<{ slot: AdSlot; script: AdScript; characters: string[] }> {
  const adVec = await embed(`${topic}. tone: ${targetTone}`);
  const rows = await scoredSlots(titleId, vecLiteral(adVec));
  if (rows.length === 0) {
    throw new Error("This title has no candidate break slots — ingest a longer script.");
  }
  const scenes = await getScenes(titleId);
  const best = rows.find((r) => r.adjacency_ok) ?? rows[0];
  const ctx = scenes.find((s) => s.id === best.scene_id);

  const slot: AdSlot = {
    scene_id: best.scene_id,
    idx: best.idx,
    start_ts: best.start_ts,
    mmss: fmtTs(best.start_ts),
    emotion_label: best.emotion_label,
    congruence: best.congruence,
    break_strength: best.break_strength,
    receptivity:
      env.tuning.congruenceWeight * best.congruence + env.tuning.breakWeight * best.break_strength,
    rationale: best.adjacency_ok
      ? `Emotionally congruent (${best.congruence.toFixed(2)}) with a ${best.emotion_label} seam at ${fmtTs(
          best.start_ts,
        )}; clean brand-safety window.`
      : `Best available break at ${fmtTs(best.start_ts)} — no fully clean adjacency window, review before use.`,
  };

  // Vision: turn the uploaded photos into vivid character descriptions so the
  // video can re-create good-looking characters from text (the upload may be poor
  // and is never used as a literal frame).
  const characters = await describeCharacters(characterImages);

  const script = await generateAdScript(
    { topic, targetTone, sceneContext: ctx?.descriptor ?? ctx?.text, characters },
    durationS,
  );
  return { slot, script, characters };
}
