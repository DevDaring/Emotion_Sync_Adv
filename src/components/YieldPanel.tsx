"use client";

import type { YieldResult } from "@/lib/types";

function fmtTs(s: number): string {
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

export default function YieldPanel({ result }: { result: YieldResult }) {
  const { allocations, optimisedYield, naiveYield, naiveViolations, upliftPct } = result;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Optimised yield" value={`$${optimisedYield.toFixed(1)}`} sub="safety-constrained EV" accent />
        <Stat label="Naive yield" value={`$${naiveYield.toFixed(1)}`} sub="congruence-only baseline" />
        <Stat
          label="Brand-safety violations avoided"
          value={String(naiveViolations)}
          sub={`${upliftPct >= 0 ? "+" : ""}${upliftPct.toFixed(1)}% yield vs naive`}
          danger={naiveViolations > 0}
        />
      </div>

      <div className="overflow-x-auto rounded-xl border border-ink-700">
        <table className="w-full text-left text-sm">
          <thead className="bg-ink-900/70 text-xs uppercase tracking-wide text-slate-400">
            <tr>
              <th className="px-3 py-2">Slot</th>
              <th className="px-3 py-2">Advertiser</th>
              <th className="px-3 py-2">Congruence</th>
              <th className="px-3 py-2">CPM</th>
              <th className="px-3 py-2">Expected value</th>
            </tr>
          </thead>
          <tbody>
            {allocations.map((a) => (
              <tr key={a.scene_id} className="border-t border-ink-700/60">
                <td className="px-3 py-2 text-slate-300">
                  #{a.idx} · {fmtTs(a.start_ts)}
                </td>
                <td className="px-3 py-2">
                  <div className="font-medium text-slate-100">{a.advertiser}</div>
                  <div className="text-xs text-slate-500">{a.topic}</div>
                </td>
                <td className="px-3 py-2 text-accent-400">{a.congruence.toFixed(2)}</td>
                <td className="px-3 py-2 text-slate-300">${a.bid_cpm.toFixed(0)}</td>
                <td className="px-3 py-2 font-semibold text-slate-100">${a.expected_value.toFixed(2)}</td>
              </tr>
            ))}
            {allocations.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-4 text-center text-slate-500">
                  No safe allocation possible — every break slot is inside a safety window.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">
        Global greedy allocation maximises Σ(receptivity × bid) across all slots and advertisers, subject to one
        placement per advertiser, one ad per slot, and a clean adjacency window for every placement.
      </p>
    </div>
  );
}

function Stat({
  label,
  value,
  sub,
  accent,
  danger,
}: {
  label: string;
  value: string;
  sub: string;
  accent?: boolean;
  danger?: boolean;
}) {
  return (
    <div className="rounded-xl border border-ink-700 bg-ink-900/50 p-3">
      <div className="label">{label}</div>
      <div
        className={`mt-1 text-2xl font-semibold ${
          accent ? "text-accent-400" : danger ? "text-rose-300" : "text-slate-100"
        }`}
      >
        {value}
      </div>
      <div className="text-xs text-slate-500">{sub}</div>
    </div>
  );
}
