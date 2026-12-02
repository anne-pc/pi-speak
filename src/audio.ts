import { execFile, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";

export const AUDIO_PLAYBACK_TIMEOUT_MS = 5 * 60 * 1000;

export function getAudioPlayer(
  platform: NodeJS.Platform = process.platform,
  exists: (path: string) => boolean = existsSync,
): string {
  if (platform === "darwin") {
    return exists("/usr/bin/afplay") ? "/usr/bin/afplay" : "afplay";
  }
  const candidates = [
    "/usr/bin/pw-play",
    "/usr/local/bin/pw-play",
    "/usr/bin/paplay",
    "/usr/local/bin/paplay",
    "/usr/bin/aplay",
    "/usr/local/bin/aplay",
  ];
  for (const cmd of candidates) {
    if (exists(cmd)) return cmd;
  }
  return "aplay";
}

export type WavPlayback = {
  promise: Promise<void>;
  /** Kill the player process; the promise rejects with the kill error. */
  cancel: () => void;
};

export function startWavPlayback(outPath: string): WavPlayback {
  let child: ChildProcess | undefined;
  const promise = new Promise<void>((resolve, reject) => {
    child = execFile(getAudioPlayer(), [outPath], { timeout: AUDIO_PLAYBACK_TIMEOUT_MS }, (err) =>
      err ? reject(err) : resolve(),
    );
  });
  return {
    promise,
    cancel: () => {
      child?.kill("SIGKILL");
    },
  };
}

export function playWav(outPath: string): Promise<void> {
  return startWavPlayback(outPath).promise;
}

export interface QueueItem {
  play: () => Promise<void>;
  /** Invoked by stop() when this item is the one playing. */
  cancel?: () => void;
}

export interface AudioQueue {
  enqueue(item: QueueItem): void;
  /** Drop all pending items and kill the current playback. */
  stop(): void;
  readonly size: number;
  readonly playing: boolean;
}

export function createAudioQueue(): AudioQueue {
  const queue: QueueItem[] = [];
  let playing = false;
  let current: QueueItem | undefined;

  function drain(): void {
    if (playing) return;
    const item = queue.shift();
    if (!item) return;
    playing = true;
    current = item;
    item
      .play()
      .catch(() => {})
      .finally(() => {
        playing = false;
        current = undefined;
        drain();
      });
  }

  return {
    enqueue(item: QueueItem) {
      queue.push(item);
      drain();
    },
    stop() {
      queue.length = 0;
      current?.cancel?.();
    },
    get size() {
      return queue.length;
    },
    get playing() {
      return playing;
    },
  };
}
