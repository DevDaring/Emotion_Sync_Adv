"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";

function fmt(t: number): string {
  if (!isFinite(t) || t < 0) return "0:00";
  const m = Math.floor(t / 60);
  return `${m}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
}

export default function VideoResult({ renderId }: { renderId: string }) {
  const [status, setStatus] = useState<string>("PENDING");
  const [stage, setStage] = useState<string>("video");
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [embeddedAudio, setEmbeddedAudio] = useState(false);
  const [isMock, setIsMock] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);

  // synced-fallback player state
  const [playing, setPlaying] = useState(false);
  const [cur, setCur] = useState(0);
  const [dur, setDur] = useState(0);
  const [audioBlocked, setAudioBlocked] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    let alive = true;
    const started = Date.now();
    const stop = () => {
      if (timer.current) clearInterval(timer.current);
      timer.current = null;
    };
    const tick = async () => {
      try {
        const r = await api.adRenderStatus(renderId);
        if (!alive) return;
        setStatus(r.status);
        if (r.stage) setStage(r.stage);
        if (r.status === "COMPLETED") {
          setVideoUrl(r.videoUrl);
          setAudioUrl(r.audioUrl ?? null);
          setEmbeddedAudio(!!r.embeddedAudio);
          setIsMock(!!r.isMock);
          stop();
        } else if (r.status === "FAILED") {
          setError(r.error || "Render failed");
          stop();
        }
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : "status error");
      }
      if (alive) setElapsed(Math.round((Date.now() - started) / 1000));
    };
    tick();
    timer.current = setInterval(tick, 5000);
    return () => {
      alive = false;
      stop();
    };
  }, [renderId]);

  const toggle = () => {
    const v = videoRef.current;
    if (!v) return;
    const a = audioRef.current;
    if (v.paused) {
      if (a) {
        try {
          a.currentTime = v.currentTime;
        } catch {
          /* ignore */
        }
        a.play().then(() => setAudioBlocked(false)).catch(() => setAudioBlocked(true));
      }
      v.play().catch(() => {});
      setPlaying(true);
    } else {
      v.pause();
      a?.pause();
      setPlaying(false);
    }
  };
  const onTime = () => {
    const v = videoRef.current;
    const a = audioRef.current;
    if (!v) return;
    setCur(v.currentTime);
    if (a && !a.paused && Math.abs(a.currentTime - v.currentTime) > 0.35) {
      try {
        a.currentTime = v.currentTime;
      } catch {
        /* ignore */
      }
    }
  };
  const seek = (e: React.MouseEvent<HTMLDivElement>) => {
    const v = videoRef.current;
    if (!v || !dur) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const t = Math.max(0, Math.min(dur, ((e.clientX - rect.left) / rect.width) * dur));
    v.currentTime = t;
    if (audioRef.current) {
      try {
        audioRef.current.currentTime = t;
      } catch {
        /* ignore */
      }
    }
    setCur(t);
  };

  if (error) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-4 text-sm text-rose-200">
        Render failed: {error}
      </div>
    );
  }

  if (status !== "COMPLETED") {
    const label = stage === "audio" ? "Baking the voiceover into the video (MediaConvert)…" : "Rendering on Amazon Nova Reel…";
    return (
      <div className="rounded-xl border border-ink-700 bg-ink-900/50 p-5 text-center">
        <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-ink-600 border-t-brand-400" />
        <div className="text-sm text-slate-200">{label}</div>
        <div className="text-xs text-slate-500">
          {Math.floor(elapsed / 60)}m {elapsed % 60}s elapsed · video render + audio mux take a few minutes
        </div>
      </div>
    );
  }

  if (isMock) {
    return (
      <div className="space-y-3">
        <div className="overflow-hidden rounded-xl border border-ink-700 bg-black">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={videoUrl!} alt="mock preview" className="w-full" />
        </div>
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span className="pill-ok">● mock preview</span>
          <a className="btn-ghost" href={videoUrl!} download="ad-preview.svg" target="_blank" rel="noreferrer">
            Download poster
          </a>
        </div>
      </div>
    );
  }

  // --- Preferred: single MP4 with audio baked in (native controls just work) ---
  if (embeddedAudio) {
    return (
      <div className="space-y-3">
        <div className="overflow-hidden rounded-xl border border-ink-700 bg-black">
          <video src={videoUrl!} controls autoPlay playsInline className="w-full" />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <span className="pill-ok">● rendered · ♪ sound baked in</span>
          <a className="btn-ghost" href={videoUrl!} download="ad.mp4" target="_blank" rel="noreferrer">
            Download video (with sound)
          </a>
        </div>
        <p className="text-xs text-slate-500">
          One MP4 with the voiceover muxed in (AWS Elemental MediaConvert) — plays and downloads with sound.
        </p>
      </div>
    );
  }

  // --- Fallback: silent video + separate synced narration ---
  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-xl border border-ink-700 bg-black">
        <video
          ref={videoRef}
          src={videoUrl!}
          playsInline
          className="w-full"
          onClick={toggle}
          onLoadedMetadata={(e) => setDur(e.currentTarget.duration)}
          onTimeUpdate={onTime}
          onEnded={() => {
            setPlaying(false);
            audioRef.current?.pause();
          }}
        />
        {audioUrl && <audio ref={audioRef} src={audioUrl} preload="auto" />}
        {!playing && (
          <button
            type="button"
            onClick={toggle}
            aria-label="Play ad with sound"
            className="absolute inset-0 flex items-center justify-center bg-black/30 transition hover:bg-black/20"
          >
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-500/90 text-white shadow-glow">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor">
                <path d="M8 5v14l11-7z" />
              </svg>
            </span>
          </button>
        )}
      </div>
      <div className="flex items-center gap-3">
        <button type="button" onClick={toggle} className="btn-ghost !px-3">
          {playing ? "❚❚" : "▶"}
        </button>
        <span className="w-20 text-xs tabular-nums text-slate-400">
          {fmt(cur)} / {fmt(dur)}
        </span>
        <div onClick={seek} className="h-2 flex-1 cursor-pointer rounded-full bg-ink-700">
          <div className="h-2 rounded-full bg-brand-500" style={{ width: `${dur ? (cur / dur) * 100 : 0}%` }} />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <span className="flex items-center gap-2">
          <span className="pill-ok">● rendered</span>
          {audioUrl ? (
            <span className={audioBlocked ? "pill-bad" : "pill-ok"}>
              {audioBlocked ? "tap ▶ again to enable sound" : "♪ voiceover synced (download is separate)"}
            </span>
          ) : (
            <span className="pill-bad">✕ no audio</span>
          )}
        </span>
        <span className="flex gap-2">
          <a className="btn-ghost" href={videoUrl!} download="ad.mp4" target="_blank" rel="noreferrer">
            Download video
          </a>
          {audioUrl && (
            <a className="btn-ghost" href={audioUrl} download="narration.mp3" target="_blank" rel="noreferrer">
              Download voiceover
            </a>
          )}
        </span>
      </div>
    </div>
  );
}
