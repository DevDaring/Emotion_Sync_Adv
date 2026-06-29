"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/client";
import { SAMPLE_SCRIPT, SAMPLE_TITLE } from "@/lib/sample";
import type { AdCreative, Scene, SlotCandidate, Title, YieldResult } from "@/lib/types";
import HeatmapTimeline from "@/components/HeatmapTimeline";
import SlotList from "@/components/SlotList";
import CreativeForm, { type CreativeDraft } from "@/components/CreativeForm";
import CreativeCard from "@/components/CreativeCard";
import YieldPanel from "@/components/YieldPanel";

type Health = {
  aiProvider: string;
  dbDriver: string;
  db: string;
  embedDim: number;
  embedModel: string;
};

export default function Home() {
  const [health, setHealth] = useState<Health | null>(null);
  const [healthErr, setHealthErr] = useState<string | null>(null);

  const [titles, setTitles] = useState<Title[]>([]);
  const [titleId, setTitleId] = useState<string>("");
  const [scenes, setScenes] = useState<Scene[]>([]);

  const [scriptName, setScriptName] = useState(SAMPLE_TITLE);
  const [scriptText, setScriptText] = useState("");

  const [creatives, setCreatives] = useState<AdCreative[]>([]);
  const [activeCreative, setActiveCreative] = useState<string>("");
  const [mix, setMix] = useState<string[]>([]);

  const [slots, setSlots] = useState<SlotCandidate[]>([]);
  const [yieldRes, setYieldRes] = useState<YieldResult | null>(null);

  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const flash = (e: unknown) => setErr(e instanceof Error ? e.message : String(e));

  // ---- initial load ----
  useEffect(() => {
    api.health().then(setHealth).catch((e) => setHealthErr(e.message));
    refreshTitles();
    refreshCreatives();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshTitles = useCallback(async () => {
    try {
      const t = await api.titles();
      setTitles(t);
      if (t.length && !titleId) selectTitle(t[0].id);
    } catch (e) {
      flash(e);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [titleId]);

  const refreshCreatives = useCallback(async () => {
    try {
      setCreatives(await api.creatives());
    } catch (e) {
      flash(e);
    }
  }, []);

  const selectTitle = useCallback(async (id: string) => {
    setTitleId(id);
    setSlots([]);
    setYieldRes(null);
    try {
      const { scenes } = await api.scenes(id);
      setScenes(scenes);
    } catch (e) {
      flash(e);
    }
  }, []);

  // ---- actions ----
  const ingest = async () => {
    const script = scriptText.trim() || SAMPLE_SCRIPT;
    setBusy("ingest");
    setErr(null);
    try {
      const res = await api.ingest({ name: scriptName || SAMPLE_TITLE, script });
      await refreshTitles();
      await selectTitle(res.titleId);
      setScriptText("");
    } catch (e) {
      flash(e);
    } finally {
      setBusy(null);
    }
  };

  const createCreative = async (d: CreativeDraft) => {
    setBusy("creative");
    setErr(null);
    try {
      const sceneContext = scenes.find((s) => s.is_break)?.text;
      const c = await api.createCreative({ ...d, sceneContext });
      await refreshCreatives();
      setActiveCreative(c.id);
    } catch (e) {
      flash(e);
    } finally {
      setBusy(null);
    }
  };

  const findSlots = async () => {
    if (!titleId || !activeCreative) return;
    setBusy("plan");
    setErr(null);
    setYieldRes(null);
    try {
      const res = await api.plan({ titleId, creativeId: activeCreative, limit: 10 });
      setSlots(res.candidates);
    } catch (e) {
      flash(e);
    } finally {
      setBusy(null);
    }
  };

  const optimise = async () => {
    if (!titleId || mix.length === 0) return;
    setBusy("yield");
    setErr(null);
    setSlots([]);
    try {
      setYieldRes(await api.optimize({ titleId, creativeIds: mix }));
    } catch (e) {
      flash(e);
    } finally {
      setBusy(null);
    }
  };

  const toggleMix = (id: string) =>
    setMix((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]));

  // ---- timeline markers ----
  const markers = useMemo(() => {
    if (yieldRes) {
      return yieldRes.allocations.map((a) => ({
        idx: a.idx,
        label: a.advertiser.slice(0, 2).toUpperCase(),
        kind: "chosen" as const,
      }));
    }
    const safe = slots.filter((s) => s.adjacency_ok);
    const blocked = slots.filter((s) => !s.adjacency_ok);
    return [
      ...safe.slice(0, 1).map((s) => ({ idx: s.idx, label: "AD", kind: "chosen" as const })),
      ...safe.slice(1, 4).map((s) => ({ idx: s.idx, label: "·", kind: "alt" as const })),
      ...blocked.slice(0, 3).map((s) => ({ idx: s.idx, label: "✕", kind: "blocked" as const })),
    ];
  }, [slots, yieldRes]);

  const title = titles.find((t) => t.id === titleId);

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 md:px-8">
      {/* Header */}
      <header className="mb-8 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-white">
            Reson<span className="text-brand-400">Ad</span>
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            An emotional digital twin of every title in Aurora <span className="text-slate-200">pgvector</span>. Place
            ads where they are emotionally <span className="text-accent-400">congruent</span> and land on a natural
            break — never mid-climax. Brand-safe by construction.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href="/" className="chip hover:border-brand-400 hover:text-white">← Ad Studio</a>
          <ModeBadge label="AI" value={health?.aiProvider ?? "…"} good={health?.aiProvider === "bedrock"} />
          <ModeBadge label="DB" value={health?.dbDriver ?? "…"} good={health?.dbDriver === "data-api"} />
          <ModeBadge
            label="status"
            value={health?.db ?? (healthErr ? "error" : "…")}
            good={health?.db === "connected"}
          />
        </div>
      </header>

      {(err || healthErr) && (
        <div className="mb-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-sm text-rose-200">
          {err || `Health: ${healthErr}`}
          {healthErr && (
            <span className="ml-2 text-rose-300/70">
              Is the DB initialised? Run <code className="text-rose-200">npm run db:init</code>.
            </span>
          )}
        </div>
      )}

      {/* Section 1 — emotional twin */}
      <section className="card mb-6">
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-white">1 · Emotional digital twin</h2>
            <p className="text-sm text-slate-400">Ingest a script, or pick a title already in the catalogue.</p>
          </div>
          <div className="flex items-end gap-2">
            <div>
              <label className="label">Catalogue</label>
              <select
                className="input mt-1 min-w-48"
                value={titleId}
                onChange={(e) => selectTitle(e.target.value)}
              >
                {titles.length === 0 && <option value="">— none yet —</option>}
                {titles.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.total_scenes} scenes)
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
          <div className="space-y-2">
            <input
              className="input"
              placeholder="Title name"
              value={scriptName}
              onChange={(e) => setScriptName(e.target.value)}
            />
            <textarea
              className="input h-40 resize-none font-mono text-xs"
              placeholder="Paste a script / subtitle / transcript…"
              value={scriptText}
              onChange={(e) => setScriptText(e.target.value)}
            />
            <div className="flex gap-2">
              <button
                className="btn-ghost flex-1"
                type="button"
                onClick={() => {
                  setScriptText(SAMPLE_SCRIPT);
                  setScriptName(SAMPLE_TITLE);
                }}
              >
                Load sample
              </button>
              <button className="btn-primary flex-1" type="button" onClick={ingest} disabled={busy === "ingest"}>
                {busy === "ingest" ? "Building twin…" : "Build emotional twin"}
              </button>
            </div>
            {title && (
              <p className="text-xs text-slate-500">
                {title.total_scenes} scenes · {Math.round(title.duration_s / 60)} min · {scenes.filter((s) => s.is_break).length}{" "}
                candidate seams
              </p>
            )}
          </div>

          <div>
            {scenes.length ? (
              <HeatmapTimeline scenes={scenes} markers={markers} />
            ) : (
              <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-ink-700 text-sm text-slate-500">
                Build or select a title to see its emotional arc.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Section 2 + 3 */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Creatives */}
        <section className="card">
          <h2 className="text-lg font-semibold text-white">2 · Ad creatives</h2>
          <p className="mb-4 text-sm text-slate-400">
            Bedrock abstracts a copyright-safe <span className="text-slate-200">archetype</span> from scene context and
            conditions an original creative on the target tone — never the IP.
          </p>
          <CreativeForm onCreate={createCreative} busy={busy === "creative"} />
          <div className="mt-4 space-y-2">
            {creatives.length === 0 && <p className="text-sm text-slate-500">No creatives yet — generate one above.</p>}
            {creatives.map((c) => (
              <CreativeCard
                key={c.id}
                creative={c}
                selected={activeCreative === c.id}
                onClick={() => setActiveCreative(c.id)}
              />
            ))}
          </div>
        </section>

        {/* Decisioning */}
        <section className="card">
          <h2 className="text-lg font-semibold text-white">3 · Resonance decisioning</h2>
          <p className="mb-4 text-sm text-slate-400">
            A single pgvector query ranks break slots by congruence + seam strength; the adjacency guard rejects unsafe
            placements.
          </p>

          <div className="mb-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="label">Best slots for the selected creative</span>
              <button
                className="btn-primary"
                type="button"
                onClick={findSlots}
                disabled={!activeCreative || !titleId || busy === "plan"}
              >
                {busy === "plan" ? "Matching…" : "Find best slots"}
              </button>
            </div>
            {slots.length > 0 ? (
              <SlotList candidates={slots} />
            ) : (
              <p className="text-sm text-slate-500">
                {activeCreative ? "Run a match to see ranked, brand-safe slots." : "Select a creative on the left first."}
              </p>
            )}
          </div>

          {/* Killer feature: yield optimiser */}
          <div className="rounded-xl border border-brand-500/30 bg-brand-500/5 p-3">
            <div className="mb-2 flex items-center justify-between">
              <div>
                <span className="text-sm font-semibold text-brand-400">★ Yield optimiser</span>
                <p className="text-xs text-slate-400">Allocate many advertisers across all slots — safely.</p>
              </div>
              <button
                className="btn-primary"
                type="button"
                onClick={optimise}
                disabled={mix.length === 0 || !titleId || busy === "yield"}
              >
                {busy === "yield" ? "Optimising…" : `Optimise (${mix.length})`}
              </button>
            </div>
            <div className="mb-3 grid gap-1.5 sm:grid-cols-2">
              {creatives.map((c) => (
                <CreativeCard key={c.id} creative={c} multi selected={mix.includes(c.id)} onClick={() => toggleMix(c.id)} />
              ))}
            </div>
            {yieldRes && <YieldPanel result={yieldRes} />}
          </div>
        </section>
      </div>

      <footer className="mt-10 border-t border-ink-700/60 pt-4 text-center text-xs text-slate-600">
        ResonAd · Aurora PostgreSQL + pgvector · Amazon Bedrock · Next.js on Vercel · built for the AWS hackathon
      </footer>
    </main>
  );
}

function ModeBadge({ label, value, good }: { label: string; value: string; good?: boolean }) {
  return (
    <span className={`chip ${good ? "border-accent-500/50 text-accent-400" : ""}`}>
      <span className="text-slate-500">{label}</span>
      <span className="font-medium">{value}</span>
    </span>
  );
}
