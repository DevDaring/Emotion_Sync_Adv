"use client";

import { useRef, useState } from "react";

export interface CharImage {
  label: string;
  base64: string; // data URL
  format: "jpeg";
}

/**
 * Normalise ANY uploaded image (png/jpeg/webp, with or without transparency) to
 * exactly 1280x720 and re-encode as JPEG. JPEG has no alpha channel, so the
 * result can never "contain transparency" — Nova Reel rejects images that have
 * an alpha channel even when fully opaque. Transparent areas are flattened onto
 * a solid background.
 */
function resizeToCanvas(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const W = 1280;
      const H = 720;
      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("no canvas"));
      const scale = Math.max(W / img.width, H / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      ctx.fillStyle = "#101521"; // opaque backdrop for any transparent pixels
      ctx.fillRect(0, 0, W, H);
      ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
      resolve(canvas.toDataURL("image/jpeg", 0.92)); // JPEG => no alpha channel
    };
    img.onerror = () => reject(new Error("bad image"));
    img.src = URL.createObjectURL(file);
  });
}

export default function ImageDropzone({
  images,
  onChange,
}: {
  images: CharImage[];
  onChange: (imgs: CharImage[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);

  const addFiles = async (files: FileList | File[]) => {
    setBusy(true);
    const next = [...images];
    for (const f of Array.from(files).slice(0, 8)) {
      if (!f.type.startsWith("image/")) continue;
      try {
        const base64 = await resizeToCanvas(f);
        next.push({ label: f.name.replace(/\.[^.]+$/, "").slice(0, 40), base64, format: "jpeg" });
      } catch {
        /* skip */
      }
    }
    onChange(next.slice(0, 8));
    setBusy(false);
  };

  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          addFiles(e.dataTransfer.files);
        }}
        onClick={() => inputRef.current?.click()}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-8 text-center text-sm transition ${
          drag ? "border-brand-400 bg-brand-500/5" : "border-ink-600 hover:border-ink-500"
        }`}
      >
        <div className="text-slate-300">{busy ? "Processing…" : "Drop character images here, or click to browse"}</div>
        <div className="mt-1 text-xs text-slate-500">Auto-cropped to 1280×720 · up to 8 images</div>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => e.target.files && addFiles(e.target.files)}
        />
      </div>

      {images.length > 0 && (
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {images.map((im, i) => (
            <div key={i} className="overflow-hidden rounded-lg border border-ink-700 bg-ink-900">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={im.base64} alt={im.label} className="h-20 w-full object-cover" />
              <div className="flex items-center gap-1 p-1.5">
                <input
                  className="input !py-1 text-xs"
                  value={im.label}
                  onChange={(e) => {
                    const next = [...images];
                    next[i] = { ...next[i], label: e.target.value };
                    onChange(next);
                  }}
                />
                <button
                  type="button"
                  className="px-1 text-slate-500 hover:text-rose-400"
                  onClick={() => onChange(images.filter((_, j) => j !== i))}
                  aria-label="remove"
                >
                  ✕
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
