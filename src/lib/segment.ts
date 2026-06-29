/**
 * Turn a raw script / subtitle / transcript into ordered scenes with estimated
 * timestamps. Two strategies, auto-selected:
 *   1. Screenplay slug-lines (INT./EXT./SCENE ...) when present.
 *   2. Paragraph-based windowing otherwise (subtitles, prose, transcripts).
 */

export interface RawScene {
  idx: number;
  text: string;
  start_ts: number;
  end_ts: number;
}

const SLUG = /^\s*(INT\.|EXT\.|INT\.\/EXT\.|I\/E|SCENE\s+\d+|SCENE[:\-])/i;
// Roughly: screen time grows with the amount of script in a scene.
const SECONDS_PER_WORD = 0.6;
const MIN_SCENE_S = 20;
const MAX_SCENE_S = 240;

function wordCount(s: string): number {
  return (s.match(/\S+/g) ?? []).length;
}

function bySlugLines(lines: string[]): string[] {
  const scenes: string[] = [];
  let current: string[] = [];
  let seenSlug = false;
  for (const line of lines) {
    if (SLUG.test(line)) {
      if (current.length) scenes.push(current.join("\n").trim());
      current = [line];
      seenSlug = true;
    } else {
      current.push(line);
    }
  }
  if (current.length) scenes.push(current.join("\n").trim());
  return seenSlug ? scenes.filter((s) => s.length > 0) : [];
}

function byParagraphWindows(text: string, targetWords = 120): string[] {
  const paras = text
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let buf: string[] = [];
  let count = 0;
  for (const p of paras) {
    buf.push(p);
    count += wordCount(p);
    if (count >= targetWords) {
      chunks.push(buf.join(" "));
      buf = [];
      count = 0;
    }
  }
  if (buf.length) {
    if (chunks.length && count < targetWords * 0.4) {
      chunks[chunks.length - 1] += " " + buf.join(" ");
    } else {
      chunks.push(buf.join(" "));
    }
  }
  return chunks;
}

export function segment(raw: string): RawScene[] {
  const text = raw.replace(/\r\n/g, "\n").trim();
  const lines = text.split("\n");
  let parts = bySlugLines(lines);
  if (parts.length < 2) parts = byParagraphWindows(text);
  if (parts.length === 0) parts = [text];

  let cursor = 0;
  return parts.map((t, idx) => {
    const dur = Math.round(Math.min(MAX_SCENE_S, Math.max(MIN_SCENE_S, wordCount(t) * SECONDS_PER_WORD)));
    const start_ts = cursor;
    const end_ts = cursor + dur;
    cursor = end_ts;
    return { idx, text: t, start_ts, end_ts };
  });
}
