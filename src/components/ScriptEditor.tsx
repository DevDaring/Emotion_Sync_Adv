"use client";

import type { AdShot } from "@/lib/types";

function download(filename: string, text: string, type: string) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ScriptEditor({
  headline,
  shots,
  onHeadline,
  onShots,
}: {
  headline: string;
  shots: AdShot[];
  onHeadline: (v: string) => void;
  onShots: (s: AdShot[]) => void;
}) {
  const update = (i: number, patch: Partial<AdShot>) => {
    const next = shots.map((s, j) => (j === i ? { ...s, ...patch } : s));
    onShots(next);
  };

  const toMarkdown = () =>
    `# ${headline}\n\n` +
    shots
      .map(
        (s, i) =>
          `## Shot ${i + 1} (${s.seconds}s)\n**Visual:** ${s.text}\n\n**VO:** ${s.vo}\n`,
      )
      .join("\n");

  return (
    <div className="space-y-3">
      <div>
        <label className="label">Headline</label>
        <input className="input mt-1" value={headline} onChange={(e) => onHeadline(e.target.value)} />
      </div>
      <div className="space-y-2">
        {shots.map((s, i) => (
          <div key={i} className="rounded-xl border border-ink-700 bg-ink-900/50 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300">
                Shot {i + 1} · {s.seconds}s
              </span>
              <span className="text-[11px] text-slate-500">{(i * 6) | 0}–{(i + 1) * 6}s</span>
            </div>
            <label className="label">Visual (video prompt)</label>
            <textarea
              className="input mt-1 h-16 resize-none text-sm"
              value={s.text}
              onChange={(e) => update(i, { text: e.target.value })}
            />
            <label className="label mt-2 block">Voiceover</label>
            <input
              className="input mt-1 text-sm"
              value={s.vo}
              onChange={(e) => update(i, { vo: e.target.value })}
            />
          </div>
        ))}
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          className="btn-ghost flex-1"
          onClick={() => download("ad-script.md", toMarkdown(), "text/markdown")}
        >
          Download .md
        </button>
        <button
          type="button"
          className="btn-ghost flex-1"
          onClick={() => download("ad-script.json", JSON.stringify({ headline, shots }, null, 2), "application/json")}
        >
          Download .json
        </button>
      </div>
    </div>
  );
}
