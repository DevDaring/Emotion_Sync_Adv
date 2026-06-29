"use client";

import { useState } from "react";

export interface CreativeDraft {
  advertiser: string;
  topic: string;
  targetTone: string;
  bid_cpm: number;
}

const PRESETS: CreativeDraft[] = [
  { advertiser: "Aurora Coffee", topic: "a calm morning ritual", targetTone: "warm, comforting, hopeful", bid_cpm: 14 },
  { advertiser: "Northwind Travel", topic: "weekend getaways", targetTone: "uplifting, adventurous, joyful", bid_cpm: 18 },
  { advertiser: "Sentinel Insurance", topic: "family protection", targetTone: "reassuring, steady, trustworthy", bid_cpm: 22 },
  { advertiser: "Lumen Fitness", topic: "morning workouts", targetTone: "energetic, motivating, bright", bid_cpm: 11 },
];

export default function CreativeForm({
  onCreate,
  busy,
}: {
  onCreate: (d: CreativeDraft) => void;
  busy: boolean;
}) {
  const [d, setD] = useState<CreativeDraft>(PRESETS[0]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {PRESETS.map((p) => (
          <button key={p.advertiser} className="chip hover:border-brand-400" onClick={() => setD(p)} type="button">
            {p.advertiser}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-1">
          <label className="label">Advertiser</label>
          <input className="input mt-1" value={d.advertiser} onChange={(e) => setD({ ...d, advertiser: e.target.value })} />
        </div>
        <div className="col-span-1">
          <label className="label">Bid (CPM $)</label>
          <input
            className="input mt-1"
            type="number"
            min={0}
            value={d.bid_cpm}
            onChange={(e) => setD({ ...d, bid_cpm: Number(e.target.value) })}
          />
        </div>
      </div>
      <div>
        <label className="label">Product / topic</label>
        <input className="input mt-1" value={d.topic} onChange={(e) => setD({ ...d, topic: e.target.value })} />
      </div>
      <div>
        <label className="label">Target emotional tone</label>
        <input className="input mt-1" value={d.targetTone} onChange={(e) => setD({ ...d, targetTone: e.target.value })} />
      </div>
      <button className="btn-primary w-full" onClick={() => onCreate(d)} disabled={busy} type="button">
        {busy ? "Generating creative…" : "Generate archetype-safe creative"}
      </button>
    </div>
  );
}
