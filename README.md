# ResonAd

**Contextual, brand-safe, emotionally-congruent mid-roll ad decisioning — and an
end-to-end Ad Studio that generates the ad video.**

🔗 **Live:** https://resonad.vercel.app — `/` is the **Ad Studio**, `/engine` is the
analytics dashboard.

ResonAd builds an *emotional digital twin* of a title — a per-scene emotion-vector
time-series stored in **Aurora PostgreSQL + pgvector** — then places ads where they
are emotionally **congruent** with the scene **and** land on a natural narrative
break, **never** mid-climax or beside a death/violence beat. The database is the
product: matching an ad to a slot is a single vector-similarity query with a
brand-safety adjacency guard built in.

The **Ad Studio** turns that into a product: upload a script and a few character
images, give a topic and a duration, and it returns the best insertion point
(mm:ss), an editable ad script, and a **real ad video** rendered on **Amazon Nova
Reel**.

Built for the [AWS-databases hackathon](https://h01.devpost.com/) (Track 2 —
monetisable B2B). Three AWS services (Aurora + Bedrock LLM/embeddings + Nova Reel
video), one deliberate data model, the rest is Next.js on Vercel.

---

## The Ad Studio (`/`) — the end-to-end flow

A five-step wizard:

1. **Upload a script** (`.txt/.md/.fountain`) or reuse a title already analysed.
2. **Upload character images** — a **vision model (Nova Lite, multimodal)** reads
   each photo and writes a vivid character description. The upload can be rough;
   it is **never** used as a literal video frame (that capped quality), only to
   *understand* and re-create the character from text.
3. **Brief** — ad topic, tone, and duration slider (12–120 s; live cost estimate).
4. **Best slot + editable script** — the engine returns the insertion point as
   **mm:ss** on the emotion timeline, plus a shot-by-shot ad script (one ~6 s shot
   per entry, conditioned on the character descriptions) you can edit and
   **download** (`.md`/`.json`).
5. **Generate video** — after entering a **voucher code** (so only you can spend
   your AWS budget), the ad is rendered on **Amazon Nova Reel** (text-to-video,
   multi-shot) with an **Amazon Polly** voiceover, then **AWS Elemental
   MediaConvert** muxes the two into a single MP4 with a real audio track. It
   plays and **downloads with sound** baked in.

### How a render is produced (tech)

```
character photos ──▶ Nova Lite (vision)  ──▶ character descriptions
script + topic   ──▶ resonance query (Aurora pgvector) ──▶ best slot (mm:ss)
descriptions     ──▶ Nova Lite (text)    ──▶ editable shot-by-shot ad script
shots (text)     ──▶ Nova Reel 1.1 (StartAsyncInvoke) ──▶ silent .mp4 in S3
voiceover lines  ──▶ Amazon Polly (generative) ──────────▶ narration .mp3 in S3
silent.mp4 + .mp3 ─▶ AWS Elemental MediaConvert ─────────▶ final .mp4 (AAC audio) in S3
            UI polls a 2-stage status route ──▶ one presigned MP4, sound included
```

Quality comes from **understanding the photo and generating a fresh character via
text-to-video**, not from forcing a low-res still as the first frame. Nova Reel
output is silent, so **MediaConvert muxes the Polly narration into the video** —
the final MP4 carries a real AAC audio track, so it has sound on both playback and
download (no client-side audio syncing). The status route is a two-stage async
state machine: poll Nova Reel → when done, start the MediaConvert job → poll it →
return the muxed file.

## What the engine does (`/engine`)

1. **Emotional digital twin.** Ingest a script / subtitle / transcript. It is
   segmented into scenes; each scene gets a valence/arousal reading and emotion
   label (Bedrock **Nova Lite**), plus a 1024-dim emotion embedding (Bedrock Titan
   Embeddings v2). Stored as a vector time-series in `scenes`.
2. **Narrative-seam detection.** `break_strength` is computed from the *emotional
   discontinuity* between adjacent scene vectors, biased toward calmer scenes —
   you break after a lull, never in a tension peak.
3. **Resonance decisioning.** One pgvector query ranks break slots by
   `congruence × 0.6 + break_strength × 0.4`, where congruence is cosine
   similarity between the ad's emotion vector and the scene's.
4. **Brand-Safety Adjacency Guard.** A `NOT EXISTS` sub-query rejects any slot
   with a negative, high-arousal, or flagged (death/violence/disturbing) scene
   inside the adjacency window. Brand-safe *by construction*.
5. **Archetype-based, copyright-safe creative.** Bedrock abstracts a reusable
   character *archetype* (e.g. "weary mentor, dry humour, mid-50s") from scene
   context and conditions an original ad on the archetype + target tone — never
   the source IP. The Studio's video shots inherit the same rule.
6. **★ Yield Optimiser (the killer feature).** Global, safety-constrained
   allocation of *many advertisers across many slots* — maximising
   Σ(receptivity × bid) — compared live against a naive congruence-only baseline,
   reporting the brand-safety violations it avoids. This is the "designed for
   scale" story the DB judges want.

---

## Architecture

```
 Next.js (App Router) on Vercel
   ├─ /                  Ad Studio wizard (upload → slot → script → video)
   ├─ /engine            resonance + yield analytics dashboard
   ├─ /api/ad/plan       vision (photos) + resonance slot + ad script
   ├─ /api/ad/render     Nova Reel StartAsyncInvoke + Polly → S3 (voucher-gated)
   ├─ /api/ad/render/status   2-stage: Nova Reel → MediaConvert mux → final MP4
   ├─ /api/ingest        segment → Nova Lite emotion → Titan embed → store twin
   ├─ /api/plan          resonance query + adjacency guard → ranked slots
   └─ /api/optimize      multi-advertiser yield optimiser
        │                                   │
        ▼ RDS Data API (no pool pain)       ▼ async video + narration → S3
 Aurora PostgreSQL Serverless v2 + pgvector        S3 (output.mp4 + narration.mp3 → final.mp4)
        ▲                                          ▲ presigned GET (1h)
        │  Amazon Bedrock: Titan Embeddings v2 · Nova Lite (text + vision) · Nova Reel 1.1 (video)
        │  Amazon Polly: generative voiceover   ·   AWS Elemental MediaConvert: audio mux
```

### Model choices (and one AWS billing gotcha)

All AI is **first-party Amazon Bedrock**, on purpose:

| Job | Model | Why |
| --- | --- | --- |
| Embeddings | `amazon.titan-embed-text-v2:0` | 1024-dim, first-party |
| Text (emotion, archetype, ad script) | `amazon.nova-lite-v1:0` | first-party, ~$0.06/1M tokens |
| Vision (understand character photos) | `amazon.nova-lite-v1:0` (multimodal) | same model, image input |
| Ad video | `amazon.nova-reel-v1:1` | first-party, multi-shot, $0.08/s @720p |
| Voiceover | Amazon **Polly** (generative, e.g. `Ruth`) | natural neural TTS, first-party |
| Audio mux | AWS Elemental **MediaConvert** | bakes voiceover into one MP4 (AAC) |

> **Why Nova and not Claude?** Anthropic Claude on Bedrock is sold through **AWS
> Marketplace**, which needs a Marketplace-eligible payment method (a card). On
> accounts billed via other methods (e.g. UPI AutoPay in India) Claude returns
> `INVALID_PAYMENT_INSTRUMENT`. Amazon's own **Nova** and **Titan** models bill
> through normal AWS, so they "just work". To use Claude instead, set
> `BEDROCK_TEXT_MODEL_ID` to a Claude inference profile and add a card.

> **Nova Reel is async.** `StartAsyncInvoke` writes `output.mp4` to
> `s3://<bucket>/<prefix>/<id>/<invocationId>/output.mp4`; the status route polls
> `GetAsyncInvoke` and returns a 1-hour presigned URL. A 12 s clip renders in
> ~3 min; multi-shot 30–40 s takes longer. Use **v1:1** — multi-shot is a 1.1
> feature (v1.0 only does single 6 s `TEXT_VIDEO`).

Everything is driven by `.env`. **No secret is hard-coded anywhere** — the only
module that reads `process.env` is [`src/lib/env.ts`](src/lib/env.ts).

Two swappable backends, chosen by env, so the same code runs on a laptop and on
Vercel:

| Concern | Local default | Production |
| --- | --- | --- |
| AI (`AI_PROVIDER`) | `mock` (offline, deterministic, free) | `bedrock` |
| DB (`DB_DRIVER`) | `pg` (Docker pgvector) | `data-api` (Aurora Serverless v2) |

The `mock` AI provider is not a stub: it produces feature-hashed embeddings and a
lexicon-based valence/arousal reading, so the **entire pipeline is meaningful and
demoable with zero AWS credentials**.

---

## Run locally (5 minutes, no AWS needed)

Prereqs: Node 18.18+ and Docker.

```bash
cd Codes
cp .env.example .env          # defaults: AI_PROVIDER=mock, DB_DRIVER=pg
npm install

docker compose up -d          # local Postgres + pgvector on :5432

npm run demo                  # db:init + db:seed + ingest:sample
npm run dev                   # http://localhost:3000
```

Open `/` (the **Ad Studio**): load the sample script, optionally drop a couple of
images, set a topic + duration, get the best slot + editable script, then
**Generate** — in mock mode you get a placeholder poster (no AWS/cost); with
`AI_PROVIDER=bedrock` + an S3 bucket you get a real Nova Reel video. The `/engine`
dashboard drives the resonance/yield analytics (**Find best slots**, **Optimise**).
Header badges show the active AI/DB mode.

> Windows without Docker? Install [PostgreSQL] + the `vector` extension, set
> `DATABASE_URL` accordingly, then `npm run demo`.

[PostgreSQL]: https://www.postgresql.org/download/windows/

### Turn on real Bedrock locally

In `.env`:

```ini
AI_PROVIDER=bedrock
AWS_REGION=us-east-1
AWS_ACCESS_KEY_ID=...
AWS_SECRET_ACCESS_KEY=...
```

In the **Bedrock console → Model access**, enable **Titan Text Embeddings v2**,
**Nova Lite**, and (for the Studio) **Nova Reel**. Amazon's own models are usually
on by default. **Amazon Polly** (the voiceover) needs no model-access step — just
the `polly:SynthesizeSpeech` IAM permission. Re-run
`npm run db:seed && npm run ingest:sample` to regenerate with real embeddings.

For the **Ad Studio video**, also set up S3 (see Deploy step 2b) and add to `.env`:

```ini
VIDEO_MODEL_ID=amazon.nova-reel-v1:1
S3_VIDEO_BUCKET=resonad-video-<account-id>-us-east-1
S3_VIDEO_PREFIX=renders/
```

---

## Deploy: Aurora (Data API) + Bedrock + Vercel

### 1. Aurora PostgreSQL Serverless v2 with the Data API

1. Create an **Aurora PostgreSQL** Serverless v2 cluster (engine ≥ 15.3 for
   pgvector; ≥ 16 recommended for HNSW).
2. Enable the **RDS Data API** on the cluster (Connectivity → "RDS Data API").
3. Store the DB credentials in **AWS Secrets Manager** (a username/password
   secret tied to the cluster).
4. Note the **cluster ARN** and the **secret ARN**.

### 2. App permissions

The Vercel deployment needs an IAM principal allowed to call:

- `rds-data:ExecuteStatement` (scoped to your cluster ARN)
- `secretsmanager:GetSecretValue` (scoped to your secret ARN)
- `bedrock:InvokeModel`, `bedrock:StartAsyncInvoke`, `bedrock:GetAsyncInvoke`
- `polly:SynthesizeSpeech` (the voiceover)
- `mediaconvert:CreateJob`, `mediaconvert:GetJob`, `mediaconvert:DescribeEndpoints`
  and `iam:PassRole` (to pass the MediaConvert service role)
- `s3:PutObject` + `s3:GetObject` on the video bucket (Bedrock writes the video and
  the app writes the narration + presigns reads)

Simplest: a dedicated IAM **user** with **AmazonBedrockFullAccess**, **AmazonPollyFullAccess**,
**AWSElementalMediaConvertFullAccess** (includes the scoped `iam:PassRole`), **AmazonS3FullAccess**,
**AmazonRDSDataFullAccess**, and **SecretsManagerReadWrite**; use its access keys in the Vercel env vars.

Separately, MediaConvert needs its **own service role** (it assumes this to read/write S3):
create an IAM role trusting `mediaconvert.amazonaws.com` with **AmazonS3FullAccess**
(named e.g. `MediaConvert_Default_Role`) and put its ARN in `MEDIACONVERT_ROLE_ARN`.

### 2b. S3 bucket for the Ad Studio video

```bash
aws s3api create-bucket --bucket resonad-video-<account-id>-us-east-1 --region us-east-1
```

Nova Reel writes `output.mp4` (and per-shot clips) under
`s3://<bucket>/renders/<id>/<invocationId>/`; the app generates a 1-hour presigned
URL for playback. No bucket policy is needed — access is via the IAM user above.

### 3. Initialise the schema against Aurora

From your machine, with `.env` pointed at Aurora:

```ini
DB_DRIVER=data-api
RDS_RESOURCE_ARN=arn:aws:rds:...:cluster:...
RDS_SECRET_ARN=arn:aws:secretsmanager:...
RDS_DATABASE=resonad
AI_PROVIDER=bedrock
```

```bash
npm run db:init
npm run db:seed
npm run ingest:sample
```

(`db:init` auto-splits the schema into per-statement calls for the Data API and
keeps `vector(N)` in sync with `EMBED_DIM`.)

### 4. Vercel

```bash
npm i -g vercel
vercel            # link the project (root = Codes/)
```

In **Vercel → Project → Settings → Environment Variables**, add every key from
`.env.example` (production values): `AI_PROVIDER=bedrock`, `DB_DRIVER=data-api`,
the `RDS_*` ARNs, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`,
`BEDROCK_TEXT_MODEL_ID`, the **video** vars (`VIDEO_MODEL_ID`, `S3_VIDEO_BUCKET`,
`S3_VIDEO_PREFIX`), the **voiceover** vars (`VIDEO_VOICE_ID`, `VIDEO_VOICE_ENGINE`),
the **mux** vars (`ENABLE_VIDEO_MUX`, `MEDIACONVERT_ROLE_ARN`), and
`VIDEO_ACCESS_CODES` — comma-separated voucher codes that gate paid renders so only
you can trigger them. Then:

```bash
vercel --prod
```

The Ad Studio is built for serverless limits: `/api/ad/render` returns a job id
**immediately** (the render runs async on Bedrock), and `/api/ad/render/status`
only polls — so no function ever runs for minutes. (`vercel.json` raises the
ingest timeout; on the Hobby plan a large *in-browser* ingest may still exceed
60 s — run `npm run ingest:sample` from a machine/CI instead.)

---

## The query that is the whole pitch

From [`src/lib/engine.ts`](src/lib/engine.ts):

```sql
SELECT s.id AS scene_id, s.idx, s.start_ts, s.emotion_label,
       1 - (s.emotion_vec <=> :ad_vec::vector) AS congruence,
       s.break_strength,
       NOT EXISTS (
         SELECT 1 FROM scenes n
         WHERE n.title_id = s.title_id
           AND n.idx BETWEEN s.idx - :win AND s.idx + :win
           AND ( n.valence <= :negv OR n.arousal >= :peak
                 OR n.safety_tags && ARRAY['death','violence','disturbing']::text[] )
       ) AS adjacency_ok
FROM scenes s
WHERE s.title_id = :tid AND s.is_break
ORDER BY (1 - (s.emotion_vec <=> :ad_vec::vector)) * :cw + s.break_strength * :bw DESC;
```

Run it the other way (one ad vector, `WHERE s.is_break` across a 10k-title
catalogue, HNSW index on `emotion_vec`) and you get "best slots in the entire
library for this campaign" — the scale story.

---

## How it maps to the judging criteria

- **Technical implementation** — pgvector decisioning + HNSW + the RDS Data API on
  serverless; a deliberate, indexed data model ([`sql/schema.sql`](sql/schema.sql));
  six Bedrock/Polly model calls orchestrated behind three async-safe routes.
- **Design** — the emotion-arc heatmap is rendered from the live vector time-series;
  the five-step Studio turns the engine into a usable product (slot → editable
  script → video with synced voiceover).
- **Potential impact** — a real ad-ops pain (brand-safe mid-roll placement on
  ad-supported tiers), reframed away from manipulation toward congruence + safety,
  and taken all the way to a finished, shippable ad.
- **Originality** — the brand-safety adjacency guard, the archetype abstraction, the
  safety-constrained yield optimiser, and "understand the photo, then re-create the
  character via text-to-video".

## AWS services, end to end

Aurora PostgreSQL (pgvector) · RDS Data API · Bedrock Titan Embeddings · Bedrock
Nova Lite (text + vision) · Bedrock Nova Reel (video) · Amazon Polly (voice) ·
AWS Elemental MediaConvert (audio mux) · Amazon S3 — fronted by Next.js on Vercel.
The database stays the centerpiece; everything else hangs off the per-scene emotion
vectors.

---

## Project layout

```
Codes/
├─ sql/schema.sql              data model + HNSW indexes (incl. ad_renders)
├─ src/lib/
│  ├─ env.ts                   the ONLY reader of process.env
│  ├─ db.ts                    dual driver: pg | RDS Data API (+ transient retry)
│  ├─ ai.ts                    Bedrock text + vision (Nova Lite) + Titan + mock
│  ├─ video.ts                 Nova Reel render + Polly voiceover + S3 presign + mock
│  ├─ mux.ts                   AWS MediaConvert: bake voiceover into one MP4
│  ├─ segment.ts               script → scenes
│  ├─ engine.ts                twin build, resonance query, yield, planAd
│  ├─ repo.ts                  typed persistence
│  └─ sample.ts                bundled demo title
├─ src/app/page.tsx            Ad Studio wizard (home)
├─ src/app/engine/page.tsx     resonance + yield dashboard
├─ src/app/api/ad/*            plan · render · render/status
├─ src/app/api/*               ingest · creatives · plan · optimize · scenes · titles · health
├─ src/components/*            stepper · image dropzone · script editor · video result · heatmap · …
├─ scripts/                    db:init · db:seed · ingest:sample
├─ docker-compose.yml          local pgvector
└─ .env.example                copy to .env
```

## Security notes

- No credentials in source. `.env` is git-ignored; only `.env.example` is tracked.
- Scope IAM to the specific cluster/secret/model ARNs in production.
- The `mock` provider keeps demos and CI fully offline and cost-free.
