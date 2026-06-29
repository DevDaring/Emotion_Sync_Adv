-- =============================================================================
-- ResonAd schema — Aurora PostgreSQL + pgvector
-- The database is the centerpiece: a per-scene emotion vector time-series, an
-- ad-creative emotion catalogue, and the resulting insertion plans.
--
-- NOTE: vector(1024) must match EMBED_DIM. If you change the embedding
-- dimension, change it here AND in .env (EMBED_DIM) and re-run db:init.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- A title is one piece of content (film / episode) whose script has been ingested.
CREATE TABLE IF NOT EXISTS titles (
  id           uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  name         text NOT NULL,
  kind         text NOT NULL DEFAULT 'film',     -- film | episode | trailer
  total_scenes int  NOT NULL DEFAULT 0,
  duration_s   int  NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- The emotional digital twin: one row per scene, in narrative order.
-- emotion_vec is a semantic+emotional embedding used for similarity matching.
CREATE TABLE IF NOT EXISTS scenes (
  id             uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  title_id       uuid NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
  idx            int  NOT NULL,                  -- 0-based narrative order
  start_ts       int  NOT NULL,                  -- seconds from title start
  end_ts         int  NOT NULL,
  text           text NOT NULL,
  valence        real NOT NULL,                  -- -1 (negative) .. 1 (positive)
  arousal        real NOT NULL,                  -- 0 (calm) .. 1 (intense)
  emotion_label  text NOT NULL,                  -- e.g. grief, joy, tension, calm
  descriptor     text NOT NULL DEFAULT '',       -- short emotional summary (embedded)
  safety_tags    text[] NOT NULL DEFAULT '{}',   -- death, violence, sex, slur, ...
  emotion_vec    vector(1024) NOT NULL,
  is_break       boolean NOT NULL DEFAULT false, -- natural narrative seam?
  break_strength real NOT NULL DEFAULT 0,        -- 0..1 strength of the seam
  UNIQUE (title_id, idx)
);

-- Ad inventory. Each creative carries the emotional tone it was conditioned on,
-- plus an archetype string (copyright-safe character abstraction).
CREATE TABLE IF NOT EXISTS ad_creatives (
  id             uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  advertiser     text NOT NULL,
  topic          text NOT NULL,
  archetype      text NOT NULL DEFAULT '',
  emotion_label  text NOT NULL,
  descriptor     text NOT NULL DEFAULT '',
  headline       text NOT NULL DEFAULT '',
  script         text NOT NULL DEFAULT '',       -- voiceover / ad copy
  storyboard     jsonb NOT NULL DEFAULT '[]',    -- [{shot, vo}]
  asset_url      text,                           -- poster (data URL) if generated
  bid_cpm        real NOT NULL DEFAULT 10,       -- advertiser bid, used by yield optimizer
  safety_tags    text[] NOT NULL DEFAULT '{}',
  emotion_vec    vector(1024) NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- The decisions the engine made: which creative goes in which scene, and why.
CREATE TABLE IF NOT EXISTS insertion_plans (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  title_id          uuid NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
  scene_id          uuid NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
  creative_id       uuid NOT NULL REFERENCES ad_creatives(id) ON DELETE CASCADE,
  receptivity_score real NOT NULL,
  congruence_score  real NOT NULL,
  break_strength    real NOT NULL,
  adjacency_ok      boolean NOT NULL,
  rationale         jsonb NOT NULL DEFAULT '{}',
  created_at        timestamptz NOT NULL DEFAULT now()
);

-- Ad Studio render jobs. Nova Reel is asynchronous (StartAsyncInvoke writes the
-- video to S3), so the job is tracked here and the UI polls until it completes.
CREATE TABLE IF NOT EXISTS ad_renders (
  id             uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  title_id       uuid REFERENCES titles(id) ON DELETE SET NULL,
  scene_id       uuid REFERENCES scenes(id) ON DELETE SET NULL,
  topic          text NOT NULL DEFAULT '',
  target_tone    text NOT NULL DEFAULT '',
  duration_s     int  NOT NULL DEFAULT 36,
  mode           text NOT NULL DEFAULT 'MULTI_SHOT_MANUAL',
  shots          jsonb NOT NULL DEFAULT '[]',
  status         text NOT NULL DEFAULT 'PENDING',   -- PENDING|INPROGRESS|COMPLETED|FAILED
  invocation_arn text,
  output_uri     text,
  audio_uri      text,
  error          text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE ad_renders ADD COLUMN IF NOT EXISTS audio_uri text;
ALTER TABLE ad_renders ADD COLUMN IF NOT EXISTS mux_job_id text;
ALTER TABLE ad_renders ADD COLUMN IF NOT EXISTS final_uri text;

-- ---------------------------------------------------------------------------
-- Indexes. HNSW for cosine similarity on both vector columns. These are what
-- make "best slot across a 10,000-title catalogue" a single fast query.
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS scenes_title_idx        ON scenes (title_id, idx);
CREATE INDEX IF NOT EXISTS scenes_break_idx        ON scenes (title_id) WHERE is_break;
CREATE INDEX IF NOT EXISTS scenes_emotion_hnsw     ON scenes      USING hnsw (emotion_vec vector_cosine_ops);
CREATE INDEX IF NOT EXISTS creatives_emotion_hnsw  ON ad_creatives USING hnsw (emotion_vec vector_cosine_ops);
CREATE INDEX IF NOT EXISTS plans_title_idx         ON insertion_plans (title_id, created_at DESC);
CREATE INDEX IF NOT EXISTS renders_created_idx      ON ad_renders (created_at DESC);
