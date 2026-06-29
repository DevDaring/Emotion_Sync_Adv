I'll pull up the hackathon page first so the idea fits its actual theme and judging criteria.That hackathon is squarely a fit for your idea, with one important reframing. Quick read of the rules that should drive every design choice:

The judges are almost all **AWS Databases people** (Director of PM for AWS Databases, NoSQL SAs, DB Specialist SAs). There's a dedicated **Best Technical Implementation** prize, and the rubric explicitly rewards "a deliberate data model and architecture." So the database has to be the star of the show, not plumbing. Your idea slots cleanly into **Track 2 (Monetizable B2B)**, which lists "marketing and advertising" by name. Deadline is Jun 29, 2026, prizes are $80k cash + $80k credits.

## The sharpened idea

**ResonAd (working name): a contextual mid-roll ad-decisioning engine for ad-supported streaming.** Input a script (or subtitle/transcript file) plus an advertiser brief. It builds an *emotional digital twin* of the title, finds the right narrative seams, and assembles an emotionally-congruent, copyright-clean ad to drop there. The buyer is a streaming platform or ad-ops team running an ad-supported tier (Netflix/Prime/Disney+ all have this problem right now), which makes the "real audience, shippable" story easy to tell.

One reframe worth making: "wait until the audience is emotionally down, so they're more receptive" reads as a dark pattern, and the underlying claim is not well-supported (the robust findings are *emotional congruence* and *non-disruptive placement*, not exploiting sadness). Judges scoring Impact will respond better to the defensible version: place ads where they are emotionally congruent with the scene **and** land on a natural break, never mid-climax. Keep your "receptivity score," just build it from congruence + break strength rather than viewer vulnerability.

## Killer features (the parts that win)

1. **Resonance Engine (the DB centerpiece).** Pre-compute a per-scene emotion vector for the whole script and store it as a vector time-series in Aurora **pgvector**. Matching an ad to a slot becomes a vector similarity query. You can run it both directions: best ad for a slot, or best slots across a 10,000-title catalog for one ad. That second query *is* the "designed for scale" narrative the judges want.

2. **Brand-Safety Adjacency Guard (your differentiator).** The engine refuses bad placements: no cheerful product ad right after a death scene, nothing dropped into a tension peak. This is a genuine, unsolved ad-ops pain and it flips the framing from manipulation to safety. Most original angle in the room.

3. **Archetype-based copyright-safe generation.** This is your "similar character, no infringement" concern made concrete. You never reference the source character. Bedrock extracts an *archetype* (e.g. "weary mentor, dry humor, mid-50s") plus the scene's emotional fingerprint, and generates an original ad creative conditioned on the archetype + emotion, never the IP.

4. **Receptivity heatmap timeline (Design score).** A scene-by-scene emotion arc with recommended slots marked and a one-line rationale per slot. Cheap to build, and it makes the front-end feel designed against the back-end.

## Tech stack (your stack, tightened)

Your "two live AWS services, one DB, rest is Next.js" instinct is right.

- **Vercel / v0** — Next.js UI + server routes (App Router, server actions).
- **Amazon Bedrock** — Titan Text Embeddings v2 for the emotion/semantic vectors, a Claude model for archetype extraction and ad copy. For the "video," stay light: generate a storyboard + script + TTS voiceover, and optionally one short clip via Nova Reel / stills via Nova Canvas. Do not burn the weekend on a video diffusion pipeline; it is off-theme and the engine is what scores.
- **Aurora PostgreSQL + pgvector** — all data, reached from Vercel via the **RDS Data API** (serverless-friendly, no connection-pool pain on Vercel functions). Heavy embedding work is pre-computed in batch and stored.

Compact schema (this alone signals craftsmanship to DB judges):

```sql
scenes(id, title_id, idx, start_ts, end_ts, text,
       valence float, arousal float, emotion_label text,
       emotion_vec vector(1024), is_break bool, break_strength float)

ad_creatives(id, advertiser, topic, archetype text,
             emotion_label text, emotion_vec vector(1024),
             asset_url, safety_tags text[])

insertion_plans(id, title_id, scene_id, creative_id,
                receptivity_score float, congruence_score float,
                adjacency_ok bool, rationale jsonb, created_at)
```

Core query, the whole pitch in eight lines:

```sql
SELECT s.id, s.start_ts,
       1 - (s.emotion_vec <=> :ad_vec) AS congruence,
       s.break_strength
FROM scenes s
WHERE s.title_id = :tid AND s.is_break
  AND NOT EXISTS (/* adjacency guard: no negative scene within 2 slots */)
ORDER BY (1 - (s.emotion_vec <=> :ad_vec)) * 0.6 + s.break_strength * 0.4 DESC
LIMIT 5;
```

How it maps to the four criteria: **Tech** = pgvector decisioning + Data API on serverless; **Design** = the heatmap timeline tied to live queries; **Impact** = real ad-ops problem with brand-safety teeth; **Originality** = the adjacency guard and archetype abstraction.

Want me to scaffold the Next.js + Data API + pgvector starter, or write the batch embedding job that populates `scenes` from a script first?