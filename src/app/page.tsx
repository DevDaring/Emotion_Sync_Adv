"use client";

import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/client";
import { SAMPLE_SCRIPT, SAMPLE_TITLE } from "@/lib/sample";
import type { AdShot, AdSlot, Scene, Title } from "@/lib/types";
import Stepper from "@/components/Stepper";
import ImageDropzone, { type CharImage } from "@/components/ImageDropzone";
import ScriptEditor from "@/components/ScriptEditor";
import VideoResult from "@/components/VideoResult";
import HeatmapTimeline from "@/components/HeatmapTimeline";

const STEPS = ["Script", "Characters", "Brief", "Best slot + script", "Generate video"];
const TONES = ["warm, hopeful, reassuring", "uplifting, adventurous, joyful", "energetic, bright, motivating", "calm, premium, cinematic"];
const VIDEO_COST_PER_SECOND = 0.08;

export default function Studio() {
  const [health, setHealth] = useState<{ aiProvider: string; dbDriver: string; db: string } | null>(null);
  const [step, setStep] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // step 0 — script
  const [titles, setTitles] = useState<Title[]>([]);
  const [useExisting, setUseExisting] = useState(false);
  const [titleId, setTitleId] = useState("");
  const [scriptName, setScriptName] = useState(SAMPLE_TITLE);
  const [scriptText, setScriptText] = useState("");

  // step 1 — characters
  const [images, setImages] = useState<CharImage[]>([]);

  // step 2 — brief
  const [topic, setTopic] = useState("a calm morning coffee ritual");
  const [tone, setTone] = useState(TONES[0]);
  const [durationS, setDurationS] = useState(36);

  // step 3 — plan result
  const [planTitleId, setPlanTitleId] = useState<string | null>(null);
  const [slot, setSlot] = useState<AdSlot | null>(null);
  const [headline, setHeadline] = useState("");
  const [shots, setShots] = useState<AdShot[]>([]);
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [characters, setCharacters] = useState<string[]>([]);

  // step 4 — render
  const [renderId, setRenderId] = useState<string | null>(null);
  const [costEstimate, setCostEstimate] = useState(0);
  const [accessCode, setAccessCode] = useState("");

  useEffect(() => {
    api.health().then(setHealth).catch(() => {});
    api.titles().then(setTitles).catch(() => {});
  }, []);

  const flash = (e: unknown) => setErr(e instanceof Error ? e.message : String(e));
  const cost = useMemo(() => (durationS * VIDEO_COST_PER_SECOND).toFixed(2), [durationS]);
  const shotCount = useMemo(() => Math.max(2, Math.min(20, Math.round(durationS / 6))), [durationS]);

  const onScriptFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      setScriptText(String(reader.result ?? ""));
      setScriptName(file.name.replace(/\.[^.]+$/, "").slice(0, 80) || "Untitled");
      setUseExisting(false);
    };
    reader.readAsText(file);
  };

  const canLeaveScript = useExisting ? !!titleId : scriptText.trim().length > 20;

  const runPlan = async () => {
    setBusy("plan");
    setErr(null);
    try {
      const imgs = images.map((i) => ({ label: i.label, base64: i.base64, format: i.format }));
      const body = useExisting
        ? { titleId, topic, targetTone: tone, durationS, images: imgs }
        : { name: scriptName, script: scriptText, topic, targetTone: tone, durationS, images: imgs };
      const res = await api.adPlan(body);
      setPlanTitleId(res.titleId);
      setSlot(res.slot);
      setHeadline(res.script.headline);
      setShots(res.script.shots);
      setCharacters(res.characters ?? []);
      try {
        const sc = await api.scenes(res.titleId);
        setScenes(sc.scenes);
      } catch {
        setScenes([]);
      }
      setStep(3);
    } catch (e) {
      flash(e);
    } finally {
      setBusy(null);
    }
  };

  const runGenerate = async () => {
    setBusy("render");
    setErr(null);
    try {
      // Text-to-video: shots carry only text/vo. The uploaded photos already
      // shaped the script via vision; they are not sent as video frames.
      const payloadShots = shots.map((s) => ({ text: s.text, vo: s.vo }));
      const res = await api.adRender({
        titleId: planTitleId,
        sceneId: slot?.scene_id,
        topic,
        targetTone: tone,
        durationS,
        accessCode: accessCode.trim(),
        shots: payloadShots,
      });
      setRenderId(res.renderId);
      setCostEstimate(res.estimatedCostUsd ?? Number(cost));
      setStep(4);
    } catch (e) {
      flash(e);
    } finally {
      setBusy(null);
    }
  };

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 md:px-8">
      {/* Header */}
      <header className="mb-6 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-white">
            Reson<span className="text-brand-400">Ad</span> <span className="text-slate-500">Studio</span>
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            Upload a script and your characters, pick a topic and length. Get the best mid-roll slot, an editable ad
            script, and a real ad video — generated on <span className="text-accent-400">Amazon Nova Reel</span>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href="/engine" className="chip hover:border-brand-400 hover:text-white">Engine dashboard →</a>
          <span className={`chip ${health?.aiProvider === "bedrock" ? "border-accent-500/50 text-accent-400" : ""}`}>
            <span className="text-slate-500">AI</span> {health?.aiProvider ?? "…"}
          </span>
          <span className={`chip ${health?.db === "connected" ? "border-accent-500/50 text-accent-400" : ""}`}>
            <span className="text-slate-500">DB</span> {health?.db ?? "…"}
          </span>
        </div>
      </header>

      <div className="mb-5">
        <Stepper step={step} steps={STEPS} />
      </div>

      {err && (
        <div className="mb-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-sm text-rose-200">
          {err}
        </div>
      )}

      {/* STEP 0 — script */}
      {step === 0 && (
        <section className="card space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-white">1 · Your film / series script</h2>
            <p className="text-sm text-slate-400">Upload a script file, paste it, or reuse one already analysed.</p>
          </div>
          <div className="flex gap-2 text-sm">
            <button className={`chip ${!useExisting ? "border-brand-400 text-white" : ""}`} onClick={() => setUseExisting(false)} type="button">
              Upload / paste
            </button>
            <button
              className={`chip ${useExisting ? "border-brand-400 text-white" : ""}`}
              onClick={() => setUseExisting(true)}
              type="button"
              disabled={titles.length === 0}
            >
              Use existing title{titles.length ? ` (${titles.length})` : ""}
            </button>
          </div>

          {useExisting ? (
            <select className="input" value={titleId} onChange={(e) => setTitleId(e.target.value)}>
              <option value="">— choose a title —</option>
              {titles.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.total_scenes} scenes)
                </option>
              ))}
            </select>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                <label className="btn-ghost cursor-pointer">
                  Upload .txt / .md
                  <input
                    type="file"
                    accept=".txt,.md,.fountain,text/plain"
                    className="hidden"
                    onChange={(e) => e.target.files?.[0] && onScriptFile(e.target.files[0])}
                  />
                </label>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    setScriptText(SAMPLE_SCRIPT);
                    setScriptName(SAMPLE_TITLE);
                  }}
                >
                  Load sample
                </button>
              </div>
              <input className="input" placeholder="Title name" value={scriptName} onChange={(e) => setScriptName(e.target.value)} />
              <textarea
                className="input h-48 resize-none font-mono text-xs"
                placeholder="Paste script / subtitles / transcript…"
                value={scriptText}
                onChange={(e) => setScriptText(e.target.value)}
              />
            </div>
          )}

          <div className="flex justify-end">
            <button className="btn-primary" disabled={!canLeaveScript} onClick={() => setStep(1)} type="button">
              Next: characters →
            </button>
          </div>
        </section>
      )}

      {/* STEP 1 — characters */}
      {step === 1 && (
        <section className="card space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-white">2 · Character images</h2>
            <p className="text-sm text-slate-400">
              An AI vision model reads these to re-create good-looking characters in the ad. The photos can be rough —
              they are never used as raw video frames. Optional.
            </p>
          </div>
          <ImageDropzone images={images} onChange={setImages} />
          <div className="flex justify-between">
            <button className="btn-ghost" onClick={() => setStep(0)} type="button">← Back</button>
            <button className="btn-primary" onClick={() => setStep(2)} type="button">Next: brief →</button>
          </div>
        </section>
      )}

      {/* STEP 2 — brief */}
      {step === 2 && (
        <section className="card space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-white">3 · Advertisement brief</h2>
            <p className="text-sm text-slate-400">What is the ad about, what tone, and how long?</p>
          </div>
          <div>
            <label className="label">Ad topic / product</label>
            <input className="input mt-1" value={topic} onChange={(e) => setTopic(e.target.value)} />
          </div>
          <div>
            <label className="label">Target tone</label>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {TONES.map((t) => (
                <button key={t} type="button" className={`chip ${tone === t ? "border-brand-400 text-white" : ""}`} onClick={() => setTone(t)}>
                  {t.split(",")[0]}
                </button>
              ))}
            </div>
            <input className="input mt-2" value={tone} onChange={(e) => setTone(e.target.value)} />
          </div>
          <div>
            <label className="label">
              Ad duration: <span className="text-slate-200">{durationS}s</span> · {shotCount} shots · est. ${cost}
            </label>
            <input
              type="range"
              min={12}
              max={120}
              step={6}
              value={durationS}
              onChange={(e) => setDurationS(Number(e.target.value))}
              className="mt-2 w-full accent-brand-500"
            />
            <div className="flex justify-between text-[11px] text-slate-500"><span>12s</span><span>2 min</span></div>
          </div>
          <div className="flex justify-between">
            <button className="btn-ghost" onClick={() => setStep(1)} type="button">← Back</button>
            <button className="btn-primary" disabled={!topic.trim() || busy === "plan"} onClick={runPlan} type="button">
              {busy === "plan" ? "Analysing…" : "Find best slot + write script →"}
            </button>
          </div>
        </section>
      )}

      {/* STEP 3 — plan result */}
      {step === 3 && slot && (
        <section className="space-y-5">
          <div className="card">
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div>
                <div className="label">Recommended insertion point</div>
                <div className="mt-1 text-4xl font-semibold text-accent-400">{slot.mmss}</div>
                <div className="mt-1 text-sm text-slate-400">
                  scene #{slot.idx} · {slot.emotion_label} · congruence {slot.congruence.toFixed(2)} · receptivity{" "}
                  {slot.receptivity.toFixed(2)}
                </div>
              </div>
              <p className="max-w-sm text-sm text-slate-300">{slot.rationale}</p>
            </div>
            {scenes.length > 0 && (
              <div className="mt-4">
                <HeatmapTimeline scenes={scenes} markers={[{ idx: slot.idx, label: "AD", kind: "chosen" }]} />
              </div>
            )}
          </div>

          <div className="card">
            <h2 className="mb-1 text-lg font-semibold text-white">Editable ad script</h2>
            <p className="mb-3 text-sm text-slate-400">Tweak any shot, then download — or generate the video.</p>
            {characters.length > 0 && (
              <div className="mb-3 rounded-lg border border-ink-700 bg-ink-950/40 p-3">
                <div className="label mb-1">Characters the video will re-create (from your photos)</div>
                <ul className="space-y-1 text-xs text-slate-300">
                  {characters.map((c, i) => (
                    <li key={i}>• {c}</li>
                  ))}
                </ul>
              </div>
            )}
            <ScriptEditor headline={headline} shots={shots} onHeadline={setHeadline} onShots={setShots} />
          </div>

          <div className="card">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="flex-1">
                <label className="label">Voucher code <span className="text-slate-500">· required to generate the video</span></label>
                <input
                  className="input mt-1 font-mono tracking-wide"
                  placeholder="RSND-XXXX-XXXX-XXXX"
                  value={accessCode}
                  onChange={(e) => setAccessCode(e.target.value)}
                />
                <p className="mt-1 text-xs text-slate-500">Renders cost real money (~${cost} for {durationS}s); a valid code is needed to start one.</p>
              </div>
              <div className="flex gap-2">
                <button className="btn-ghost" onClick={() => setStep(2)} type="button">← Back</button>
                <button
                  className="btn-primary"
                  onClick={runGenerate}
                  disabled={busy === "render" || accessCode.trim().length === 0}
                  type="button"
                >
                  {busy === "render" ? "Starting render…" : `Generate ${durationS}s video →`}
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* STEP 4 — video */}
      {step === 4 && renderId && (
        <section className="card space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold text-white">5 · Your advertisement</h2>
              <p className="text-sm text-slate-400">
                Nova Reel · {durationS}s · est. ${costEstimate.toFixed(2)} · insert at <span className="text-accent-400">{slot?.mmss}</span>
              </p>
            </div>
            <button className="btn-ghost" onClick={() => setStep(3)} type="button">← Edit script</button>
          </div>
          <VideoResult renderId={renderId} />
          <div className="flex justify-end">
            <button
              className="btn-ghost"
              type="button"
              onClick={() => {
                setStep(0);
                setRenderId(null);
                setSlot(null);
              }}
            >
              Start a new ad
            </button>
          </div>
        </section>
      )}

      <footer className="mt-10 border-t border-ink-700/60 pt-4 text-center text-xs text-slate-600">
        ResonAd Studio · Aurora pgvector · Amazon Bedrock (Titan · Claude · Nova Reel) · Next.js on Vercel
      </footer>
    </main>
  );
}
