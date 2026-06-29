"use client";

export default function Stepper({ step, steps }: { step: number; steps: string[] }) {
  return (
    <ol className="flex flex-wrap items-center gap-2 text-sm">
      {steps.map((label, i) => {
        const state = i < step ? "done" : i === step ? "active" : "todo";
        return (
          <li key={label} className="flex items-center gap-2">
            <span
              className={`flex h-7 w-7 items-center justify-center rounded-full border text-xs font-semibold ${
                state === "active"
                  ? "border-brand-400 bg-brand-500/20 text-brand-400"
                  : state === "done"
                  ? "border-accent-500/50 bg-accent-500/15 text-accent-400"
                  : "border-ink-600 text-slate-500"
              }`}
            >
              {state === "done" ? "✓" : i + 1}
            </span>
            <span className={state === "todo" ? "text-slate-500" : "text-slate-200"}>{label}</span>
            {i < steps.length - 1 && <span className="mx-1 text-ink-600">→</span>}
          </li>
        );
      })}
    </ol>
  );
}
