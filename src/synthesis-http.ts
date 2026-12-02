import type { SynthesisOptions } from "./synthesis.js";

/**
 * Remote Kokoro backend for a server exposing the OpenAI-compatible
 * /v1/audio/speech endpoint (e.g. kokoro-fastapi in Docker).
 * Voice and speed are forwarded per request, so the regular voice picker works.
 */
export class KokoroHttpBackend {
  constructor(private readonly baseUrl: string) {}

  async prepare(): Promise<void> {
    // No local state to load; server errors surface on first synthesize.
  }

  async synthesize(text: string, options: SynthesisOptions): Promise<Float32Array> {
    options.signal?.throwIfAborted();
    const endpoint = `${this.baseUrl.replace(/\/+$/, "")}/v1/audio/speech`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: "kokoro",
        input: text,
        voice: options.voice,
        speed: options.speed,
        response_format: "wav",
      }),
      signal: options.signal,
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      const suffix = detail ? `: ${detail.slice(0, 200)}` : "";
      throw new Error(`Kokoro server returned ${response.status}${suffix}`);
    }
    options.signal?.throwIfAborted();
    const wav = Buffer.from(await response.arrayBuffer());
    return wavToFloat32(wav);
  }

  async dispose(): Promise<void> {}
}

/** Decode a RIFF/WAVE PCM16 mono buffer (what Kokoro servers return) to samples. */
export function wavToFloat32(wav: Buffer): Float32Array {
  if (wav.length < 44 || wav.toString("ascii", 0, 4) !== "RIFF" || wav.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("Kokoro server returned non-WAV audio");
  }

  let offset = 12;
  let numChannels = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataSize = 0;
  while (offset + 8 <= wav.length) {
    const chunkId = wav.toString("ascii", offset, offset + 4);
    const chunkSize = wav.readUInt32LE(offset + 4);
    if (chunkId === "fmt ") {
      numChannels = wav.readUInt16LE(offset + 10);
      bitsPerSample = wav.readUInt16LE(offset + 22);
    } else if (chunkId === "data") {
      dataOffset = offset + 8;
      dataSize = Math.min(chunkSize, wav.length - dataOffset);
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0) throw new Error("WAV response is missing its data chunk");
  if (bitsPerSample !== 16) throw new Error(`Unsupported WAV bit depth from Kokoro server: ${bitsPerSample}`);
  if (numChannels !== 1) throw new Error(`Expected mono WAV from Kokoro server, got ${numChannels} channels`);

  const count = Math.floor(dataSize / 2);
  const samples = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    samples[i] = wav.readInt16LE(dataOffset + i * 2) / 0x8000;
  }
  return samples;
}
