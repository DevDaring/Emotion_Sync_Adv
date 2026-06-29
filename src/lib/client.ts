"use client";

/** Thin client-side fetch wrapper that unwraps the { ok, data } envelope. */
async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const json = await res.json().catch(() => ({ ok: false, error: "Bad response" }));
  if (!res.ok || !json.ok) {
    throw new Error(json.error || `Request failed (${res.status})`);
  }
  return json.data as T;
}

export const api = {
  health: () => call<any>("/api/health"),
  titles: () => call<any[]>("/api/titles"),
  scenes: (titleId: string) => call<any>(`/api/scenes?titleId=${encodeURIComponent(titleId)}`),
  ingest: (body: { name: string; script: string; kind?: string }) =>
    call<any>("/api/ingest", { method: "POST", body: JSON.stringify(body) }),
  creatives: () => call<any[]>("/api/creatives"),
  createCreative: (body: {
    advertiser: string;
    topic: string;
    targetTone: string;
    sceneContext?: string;
    bid_cpm?: number;
  }) => call<any>("/api/creatives", { method: "POST", body: JSON.stringify(body) }),
  plan: (body: { titleId: string; creativeId: string; limit?: number }) =>
    call<any>("/api/plan", { method: "POST", body: JSON.stringify(body) }),
  optimize: (body: { titleId: string; creativeIds: string[] }) =>
    call<any>("/api/optimize", { method: "POST", body: JSON.stringify(body) }),
  adPlan: (body: {
    titleId?: string;
    name?: string;
    script?: string;
    topic: string;
    targetTone: string;
    durationS: number;
    images?: { label: string; base64: string; format: "jpeg" | "png" }[];
  }) => call<any>("/api/ad/plan", { method: "POST", body: JSON.stringify(body) }),
  adRender: (body: {
    titleId?: string | null;
    sceneId?: string | null;
    topic: string;
    targetTone: string;
    durationS: number;
    accessCode?: string;
    shots: { text: string; vo?: string; imageBase64?: string | null; imageFormat?: "png" | "jpeg" }[];
  }) => call<any>("/api/ad/render", { method: "POST", body: JSON.stringify(body) }),
  adRenderStatus: (renderId: string) =>
    call<any>(`/api/ad/render/status?renderId=${encodeURIComponent(renderId)}`),
};
