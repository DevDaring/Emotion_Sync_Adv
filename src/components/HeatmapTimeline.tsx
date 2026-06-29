"use client";

import { useMemo, useState } from "react";
import type { Scene } from "@/lib/types";

function fmtTs(s: number): string {
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

// valence -1..1 -> hue red(0) .. green(140)
function valenceColor(v: number): string {
  const hue = ((v + 1) / 2) * 140;
  return `hsl(${hue} 72% 48%)`;
}

interface Marker {
  idx: number;
  label: string;
  kind: "chosen" | "alt" | "blocked";
}

export default function HeatmapTimeline({
  scenes,
  markers = [],
  onSelect,
}: {
  scenes: Scene[];
  markers?: Marker[];
  onSelect?: (s: Scene) => void;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const colW = 26;
  const gap = 4;
  const h = 150;
  const padTop = 16;
  const padBottom = 34;
  const innerH = h - padTop - padBottom;
  const width = Math.max(scenes.length * (colW + gap) + gap, 320);

  const markerMap = useMemo(() => {
    const m = new Map<number, Marker>();
    for (const mk of markers) m.set(mk.idx, mk);
    return m;
  }, [markers]);

  const hovered = hover !== null ? scenes[hover] : null;

  return (
    <div className="relative">
      <div className="mb-2 flex items-center justify-between text-xs text-slate-400">
        <span>Emotional arc · bar height = intensity (arousal) · colour = valence</span>
        <span className="flex items-center gap-2">
          <span className="inline-block h-2 w-3 rounded-sm" style={{ background: valenceColor(-1) }} />
          negative
          <span className="inline-block h-2 w-3 rounded-sm" style={{ background: valenceColor(1) }} />
          positive
        </span>
      </div>
      <div className="overflow-x-auto rounded-xl border border-ink-700/70 bg-ink-950/50 p-2">
        <svg width={width} height={h} role="img" aria-label="Scene emotion timeline">
          {/* baseline */}
          <line x1={0} y1={padTop + innerH} x2={width} y2={padTop + innerH} stroke="#1b2236" />
          {scenes.map((s, i) => {
            const x = gap + i * (colW + gap);
            const barH = Math.max(4, s.arousal * innerH);
            const y = padTop + innerH - barH;
            const mk = markerMap.get(i);
            const isHover = hover === i;
            return (
              <g
                key={s.id}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover((p) => (p === i ? null : p))}
                onClick={() => onSelect?.(s)}
                className={onSelect ? "cursor-pointer" : ""}
              >
                <rect
                  x={x}
                  y={padTop}
                  width={colW}
                  height={innerH}
                  fill={isHover ? "#11182b" : "transparent"}
                  rx={4}
                />
                <rect
                  x={x}
                  y={y}
                  width={colW}
                  height={barH}
                  rx={3}
                  fill={valenceColor(s.valence)}
                  opacity={mk ? 1 : 0.82}
                  stroke={mk ? markerStroke(mk.kind) : "none"}
                  strokeWidth={mk ? 2 : 0}
                />
                {/* break tick */}
                {s.is_break && (
                  <circle cx={x + colW / 2} cy={padTop + innerH + 8} r={3} fill="#7c9bff" opacity={0.5 + s.break_strength * 0.5} />
                )}
                {/* marker flag */}
                {mk && (
                  <g>
                    <rect x={x + colW / 2 - 9} y={padTop - 14} width={18} height={14} rx={3} fill={markerStroke(mk.kind)} />
                    <text x={x + colW / 2} y={padTop - 4} textAnchor="middle" fontSize="9" fill="#0b0f1a" fontWeight={700}>
                      {mk.label}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
          {/* time axis labels (sparse) */}
          {scenes.map((s, i) =>
            i % Math.ceil(scenes.length / 8 || 1) === 0 ? (
              <text
                key={`t-${s.id}`}
                x={gap + i * (colW + gap) + colW / 2}
                y={h - 6}
                textAnchor="middle"
                fontSize="9"
                fill="#5b6680"
              >
                {fmtTs(s.start_ts)}
              </text>
            ) : null,
          )}
        </svg>
      </div>
      {hovered && (
        <div className="mt-2 rounded-lg border border-ink-700 bg-ink-900/90 px-3 py-2 text-xs">
          <span className="font-semibold text-slate-100">
            #{hovered.idx} · {fmtTs(hovered.start_ts)} · {hovered.emotion_label}
          </span>
          <span className="text-slate-400">
            {"  "}valence {hovered.valence.toFixed(2)} · arousal {hovered.arousal.toFixed(2)}
            {hovered.is_break ? ` · seam ${hovered.break_strength.toFixed(2)}` : ""}
            {hovered.safety_tags.length ? ` · ⚠ ${hovered.safety_tags.join(", ")}` : ""}
          </span>
          <div className="mt-1 line-clamp-2 text-slate-400">{hovered.text}</div>
        </div>
      )}
    </div>
  );
}

function markerStroke(kind: Marker["kind"]): string {
  if (kind === "chosen") return "#36e0c8";
  if (kind === "blocked") return "#fb7185";
  return "#7c9bff";
}
