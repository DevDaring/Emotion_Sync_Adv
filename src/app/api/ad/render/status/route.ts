import { NextRequest } from "next/server";
import { getRenderRow, updateRenderStatus, updateRenderMux } from "@/lib/repo";
import { getRender, presignVideo, presignAudio, presignMp4 } from "@/lib/video";
import { muxAvailable, startMux, getMuxStatus, findFinalMp4 } from "@/lib/mux";
import { ok, fail, handler } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const FAILED_MARK = "FAILED";

function dirOf(uri: string): string {
  return uri.replace(/\/?$/, "/"); // ensure trailing slash
}

export async function GET(req: NextRequest) {
  const renderId = req.nextUrl.searchParams.get("renderId");
  if (!renderId) return fail("renderId is required");

  return handler(async () => {
    const row = await getRenderRow(renderId);
    if (!row) return fail("Render not found", 404);

    // ---- terminal: muxed file already produced ----
    if (row.final_uri && row.final_uri !== FAILED_MARK) {
      return ok({ status: "COMPLETED", videoUrl: await presignMp4(row.final_uri), embeddedAudio: true });
    }
    if (row.status === "FAILED") return ok({ status: "FAILED", error: row.error });

    // ---- stage 1: Nova Reel still rendering? ----
    if (row.status !== "COMPLETED") {
      if (!row.invocation_arn) return ok({ status: row.status });
      const r = await getRender(row.invocation_arn);
      await updateRenderStatus(renderId, {
        status: r.status,
        output_uri: r.outputUri ?? row.output_uri,
        error: r.error ?? null,
      });
      if (r.status !== "COMPLETED") return ok({ status: r.status, stage: "video", error: r.error });
      row.status = "COMPLETED";
      row.output_uri = r.outputUri ?? row.output_uri;
    }

    // The silent video + (optional) narration fallback served if mux isn't used.
    const serveUnmuxed = async () => {
      const { url, isMock } = await presignVideo(row.output_uri!);
      return ok({
        status: "COMPLETED",
        videoUrl: url,
        audioUrl: await presignAudio(row.audio_uri),
        isMock,
        embeddedAudio: false,
      });
    };

    // ---- mux not applicable: mock, no audio, mux off, or earlier mux failure ----
    if (row.output_uri?.startsWith("mock://") || !row.audio_uri || !muxAvailable() || row.final_uri === FAILED_MARK) {
      return serveUnmuxed();
    }

    // ---- stage 2: MediaConvert mux ----
    const videoFile = `${dirOf(row.output_uri!)}output.mp4`;
    const destPrefix = `${dirOf(row.audio_uri.replace(/\/[^/]+$/, ""))}final/`;

    if (!row.mux_job_id) {
      try {
        const jobId = await startMux(videoFile, row.audio_uri, destPrefix);
        await updateRenderMux(renderId, { mux_job_id: jobId });
        return ok({ status: "INPROGRESS", stage: "audio" });
      } catch (e) {
        await updateRenderMux(renderId, { final_uri: FAILED_MARK });
        // eslint-disable-next-line no-console
        console.error("[mux start]", e);
        return serveUnmuxed();
      }
    }

    const ms = await getMuxStatus(row.mux_job_id);
    if (ms === "COMPLETE") {
      const finalUri = await findFinalMp4(destPrefix);
      if (finalUri) {
        await updateRenderMux(renderId, { final_uri: finalUri });
        return ok({ status: "COMPLETED", videoUrl: await presignMp4(finalUri), embeddedAudio: true });
      }
      return serveUnmuxed();
    }
    if (ms === "ERROR" || ms === "CANCELED" || ms === "UNKNOWN") {
      await updateRenderMux(renderId, { final_uri: FAILED_MARK });
      return serveUnmuxed();
    }
    return ok({ status: "INPROGRESS", stage: "audio" });
  });
}
