/** Shared domain types used across the engine, API routes and UI. */

export interface Title {
  id: string;
  name: string;
  kind: string;
  total_scenes: number;
  duration_s: number;
  created_at?: string;
}

export interface Scene {
  id: string;
  title_id: string;
  idx: number;
  start_ts: number;
  end_ts: number;
  text: string;
  valence: number;
  arousal: number;
  emotion_label: string;
  descriptor: string;
  safety_tags: string[];
  is_break: boolean;
  break_strength: number;
}

export interface StoryboardShot {
  shot: string;
  vo: string;
}

export interface AdCreative {
  id: string;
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
  created_at?: string;
}

/** A scored candidate slot returned by the resonance query. */
export interface SlotCandidate {
  scene_id: string;
  idx: number;
  start_ts: number;
  end_ts: number;
  emotion_label: string;
  valence: number;
  arousal: number;
  congruence: number;
  break_strength: number;
  receptivity: number;
  adjacency_ok: boolean;
  rationale: string;
  /** Why a guard rejected this slot, if it did. */
  blocked_reason?: string;
}

/** One row of a multi-advertiser yield-optimised allocation. */
export interface Allocation {
  scene_id: string;
  idx: number;
  start_ts: number;
  creative_id: string;
  advertiser: string;
  topic: string;
  congruence: number;
  break_strength: number;
  receptivity: number;
  bid_cpm: number;
  expected_value: number; // receptivity * bid_cpm
  rationale: string;
}

export interface YieldResult {
  allocations: Allocation[];
  optimisedYield: number;
  naiveYield: number;
  naiveViolations: number;
  upliftPct: number;
}

/** Emotion analysis for a single scene, before embedding. */
export interface EmotionAnalysis {
  valence: number;
  arousal: number;
  emotion_label: string;
  descriptor: string;
  safety_tags: string[];
}

// --------------------------------------------------------------------------
// Ad Studio
// --------------------------------------------------------------------------

/** One ~6-second shot of the editable ad script. */
export interface AdShot {
  text: string; // visual direction (becomes the Nova Reel shot prompt)
  vo: string; // voiceover / on-screen line
  seconds: number;
}

export interface AdScript {
  headline: string;
  shots: AdShot[];
}

/** The chosen insertion point, formatted for the Studio UI. */
export interface AdSlot {
  scene_id: string;
  idx: number;
  start_ts: number;
  mmss: string;
  emotion_label: string;
  congruence: number;
  break_strength: number;
  receptivity: number;
  rationale: string;
}

export type RenderStatus = "PENDING" | "INPROGRESS" | "COMPLETED" | "FAILED";

export interface AdRender {
  id: string;
  title_id: string | null;
  scene_id: string | null;
  topic: string;
  duration_s: number;
  status: RenderStatus;
  output_uri: string | null;
  error: string | null;
}
