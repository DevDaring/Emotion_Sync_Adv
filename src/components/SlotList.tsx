"use client";

import type { SlotCandidate } from "@/lib/types";

function fmtTs(s: number): string {
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

function Bar({ value, color }: { value: number; color: string }) {
  return (
    <div className="h-1.5 w-full rounded-full bg-ink-700">
      <div className="h-1.5 rounded-full" style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%`, background: color }} />
    </div>
  );
}

export default function SlotList({ candidates }: { candidates: SlotCandidate[] }) {
  if (!candidates.length) return <p className="text-sm text-slate-400">No break slots found for this title.</p>;
  return (
    <ul className="space-y-2">
      {candidates.map((c, i) => (
        <li
          key={c.scene_id}
          className={`rounded-xl border p-3 ${
            c.adjacency_ok ? "border-ink-700 bg-ink-900/50" : "border-rose-500/30 bg-rose-500/5"
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500">#{i + 1}</span>
              <span className="font-medium text-slate-100">
                Scene {c.idx} · {fmtTs(c.start_ts)}
              </span>
              <span className="chip">{c.emotion_label}</span>
            </div>
            {c.adjacency_ok ? (
              <span className="pill-ok">● brand-safe</span>
            ) : (
              <span className="pill-bad">✕ blocked</span>
            )}
          </div>
          <div className="mt-2 grid grid-cols-3 gap-3 text-xs text-slate-400">
            <div>
              <div className="mb-1 flex justify-between">
                <span>congruence</span>
                <span className="text-slate-200">{c.congruence.toFixed(2)}</span>
              </div>
              <Bar value={c.congruence} color="#36e0c8" />
            </div>
            <div>
              <div className="mb-1 flex justify-between">
                <span>break</span>
                <span className="text-slate-200">{c.break_strength.toFixed(2)}</span>
              </div>
              <Bar value={c.break_strength} color="#7c9bff" />
            </div>
            <div>
              <div className="mb-1 flex justify-between">
                <span>receptivity</span>
                <span className="text-slate-200">{c.receptivity.toFixed(2)}</span>
              </div>
              <Bar value={c.receptivity} color="#5b78f6" />
            </div>
          </div>
          <p className={`mt-2 text-xs ${c.adjacency_ok ? "text-slate-400" : "text-rose-300"}`}>{c.rationale}</p>
        </li>
      ))}
    </ul>
  );
}
