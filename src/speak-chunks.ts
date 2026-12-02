import { mkdtemp, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AudioQueue } from "./audio.js";
import type { PiSpeakSettings } from "./settings.js";
import type { SynthesisService } from "./synthesis-service.js";
import { splitSpeechChunks } from "./text.js";

export type PlaybackNotifier = (message: string, level: "error" | "warning" | "info") => void;

/**
 * Synthesize text chunk-by-chunk and enqueue each chunk for playback as soon
 * as its audio arrives. The service queue synthesizes serially while the audio
 * queue plays serially, so playback of chunk N overlaps synthesis of chunk N+1
 * and the listener hears the first chunk after roughly one chunk of latency
 * instead of waiting for the whole message.
 */
export async function enqueueChunkedSpeech(options: {
  service: SynthesisService;
  audioQueue: AudioQueue;
  settings: PiSpeakSettings;
  text: string;
  signal?: AbortSignal;
  notify?: PlaybackNotifier;
}): Promise<{ chunkCount: number }> {
  const { service, audioQueue, settings, text, signal, notify } = options;
  const chunks = splitSpeechChunks(text);
  if (chunks.length === 0) throw new Error("Missing or empty 'text' field");

  let index = 0;
  const jobs = chunks.map((chunk) => service.synthesize(settings, chunk, signal));
  await Promise.all(
    jobs.map(async (job, i) => {
      const wav = await job;
      const directory = await mkdtemp(join(tmpdir(), "pi-speak-"));
      const outPath = join(directory, `speak-${process.pid}-${Date.now()}-${i}.wav`);
      await writeFile(outPath, wav);
      let playback: import("./audio.js").WavPlayback | undefined;
      let cancelled = false;
      audioQueue.enqueue({
        cancel: () => {
          cancelled = true;
          playback?.cancel();
        },
        play: async () => {
          const { startWavPlayback } = await import("./audio.js");
          playback = startWavPlayback(outPath);
          try {
            await playback.promise;
          } catch (error) {
            // The queue drains serially and swallows rejections; surface them here,
            // except when the user stopped playback on purpose.
            if (!cancelled) {
              notify?.(
                `Playback failed: ${error instanceof Error ? error.message : String(error)}`,
                "error",
              );
            }
          } finally {
            await unlink(outPath).catch(() => undefined);
            await rm(directory, { recursive: true, force: true }).catch(() => undefined);
          }
        },
      });
      index = i + 1;
    }),
  );
  return { chunkCount: index };
}
