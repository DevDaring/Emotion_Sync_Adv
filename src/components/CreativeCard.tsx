"use client";

import type { AdCreative } from "@/lib/types";

export default function CreativeCard({
  creative,
  selected,
  multi,
  onClick,
}: {
  creative: AdCreative;
  selected?: boolean;
  multi?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group w-full overflow-hidden rounded-xl border text-left transition ${
        selected ? "border-brand-400 ring-1 ring-brand-400" : "border-ink-700 hover:border-ink-600"
      }`}
    >
      <div className="flex gap-3 p-3">
        {creative.asset_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={creative.asset_url} alt="" className="h-16 w-28 flex-none rounded-lg object-cover" />
        ) : (
          <div className="h-16 w-28 flex-none rounded-lg bg-ink-700" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-medium text-slate-100">{creative.advertiser}</span>
            <span className="chip flex-none">${creative.bid_cpm.toFixed(0)} CPM</span>
          </div>
          <p className="truncate text-xs text-slate-400">{creative.topic}</p>
          <div className="mt-1 flex flex-wrap gap-1">
            <span className="chip">{creative.emotion_label}</span>
            {multi && (
              <span className={`chip ${selected ? "border-brand-400 text-brand-400" : ""}`}>
                {selected ? "✓ in mix" : "add to mix"}
              </span>
            )}
          </div>
        </div>
      </div>
      {creative.archetype && (
        <p className="border-t border-ink-700/60 bg-ink-950/40 px-3 py-1.5 text-[11px] text-slate-500">
          archetype: {creative.archetype}
        </p>
      )}
    </button>
  );
}
