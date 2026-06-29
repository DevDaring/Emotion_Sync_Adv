/**
 * AWS Elemental MediaConvert: combine the silent Nova Reel video with the Polly
 * narration into a single MP4 that carries a real audio track. This makes the
 * downloaded file have sound (and removes any client-side audio syncing).
 *
 * The audio arrives as an ExternalAudioFileInput on the video input's audio
 * selector; the output re-encodes video (H.264 QVBR) + audio (AAC) into one MP4.
 */
import {
  MediaConvertClient,
  CreateJobCommand,
  GetJobCommand,
} from "@aws-sdk/client-mediaconvert";
import { S3Client, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { env } from "./env";

let _mc: MediaConvertClient | null = null;
function mc(): MediaConvertClient {
  if (!_mc) {
    _mc = new MediaConvertClient({
      region: env.aws.region,
      endpoint: env.video.muxEndpoint || undefined,
    });
  }
  return _mc;
}
let _s3: S3Client | null = null;
function s3(): S3Client {
  if (!_s3) _s3 = new S3Client({ region: env.aws.region });
  return _s3;
}

export function muxAvailable(): boolean {
  return env.video.muxEnabled && !!env.video.muxRoleArn;
}

function splitS3(uri: string): { bucket: string; key: string } {
  const without = uri.replace(/^s3:\/\//, "");
  const slash = without.indexOf("/");
  return { bucket: without.slice(0, slash), key: without.slice(slash + 1) };
}

/** Submit a mux job. Returns the MediaConvert job id. */
export async function startMux(
  videoFileUri: string,
  audioFileUri: string,
  destPrefix: string,
): Promise<string> {
  const out = await mc().send(
    new CreateJobCommand({
      Role: env.video.muxRoleArn,
      Settings: {
        TimecodeConfig: { Source: "ZEROBASED" },
        Inputs: [
          {
            FileInput: videoFileUri,
            TimecodeSource: "ZEROBASED",
            VideoSelector: {},
            AudioSelectors: {
              "Audio Selector 1": {
                DefaultSelection: "DEFAULT",
                ExternalAudioFileInput: audioFileUri,
              },
            },
          },
        ],
        OutputGroups: [
          {
            Name: "File Group",
            OutputGroupSettings: {
              Type: "FILE_GROUP_SETTINGS",
              FileGroupSettings: { Destination: destPrefix },
            },
            Outputs: [
              {
                ContainerSettings: { Container: "MP4", Mp4Settings: {} },
                VideoDescription: {
                  CodecSettings: {
                    Codec: "H_264",
                    H264Settings: {
                      RateControlMode: "QVBR",
                      QvbrSettings: { QvbrQualityLevel: 8 },
                      MaxBitrate: 6_000_000,
                      SceneChangeDetect: "TRANSITION_DETECTION",
                    },
                  },
                },
                AudioDescriptions: [
                  {
                    AudioSourceName: "Audio Selector 1",
                    CodecSettings: {
                      Codec: "AAC",
                      AacSettings: { Bitrate: 128_000, CodingMode: "CODING_MODE_2_0", SampleRate: 48_000 },
                    },
                  },
                ],
                NameModifier: "-final",
              },
            ],
          },
        ],
      },
    }),
  );
  if (!out.Job?.Id) throw new Error("MediaConvert did not return a job id");
  return out.Job.Id;
}

export type MuxStatus = "SUBMITTED" | "PROGRESSING" | "COMPLETE" | "CANCELED" | "ERROR" | "UNKNOWN";

export async function getMuxStatus(jobId: string): Promise<MuxStatus> {
  const out = await mc().send(new GetJobCommand({ Id: jobId }));
  return (out.Job?.Status as MuxStatus) ?? "UNKNOWN";
}

/** Locate the muxed .mp4 under the destination prefix. */
export async function findFinalMp4(destPrefix: string): Promise<string | null> {
  const { bucket, key } = splitS3(destPrefix);
  const out = await s3().send(new ListObjectsV2Command({ Bucket: bucket, Prefix: key }));
  const obj = (out.Contents ?? []).find((c) => c.Key?.toLowerCase().endsWith(".mp4"));
  return obj?.Key ? `s3://${bucket}/${obj.Key}` : null;
}
