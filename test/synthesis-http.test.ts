import assert from "node:assert/strict";
import test from "node:test";
import { KokoroHttpBackend, wavToFloat32 } from "../src/synthesis-http.js";
import { float32ToWav } from "../src/synthesis-service.js";

type FetchCall = { url: string; init: RequestInit };

function mockFetch(handler: (call: FetchCall) => Response | Promise<Response>): () => void {
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    return handler({ url: String(url), init: init ?? {} });
  }) as typeof fetch;
  return () => {
    globalThis.fetch = original;
  };
}

test("synthesize posts voice and speed to /v1/audio/speech and decodes WAV", async () => {
  const calls: FetchCall[] = [];
  const samples = new Float32Array([0, 0.5, -0.5, 1, -1]);
  const wav = float32ToWav(samples, 24000);
  const restore = mockFetch((call) => {
    calls.push(call);
    return new Response(wav, { status: 200 });
  });
  try {
    const backend = new KokoroHttpBackend("http://localhost:8880/");
    const out = await backend.synthesize("hello", { voice: "af_heart", speed: 1.5 });
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.url, "http://localhost:8880/v1/audio/speech");
    const body = JSON.parse(String(calls[0]!.init.body));
    assert.equal(body.input, "hello");
    assert.equal(body.voice, "af_heart");
    assert.equal(body.speed, 1.5);
    assert.equal(body.response_format, "wav");
    assert.equal(calls[0]!.init.method, "POST");
    assert.ok(Math.abs(out[1]! - 0.5) < 1e-4);
    assert.ok(Math.abs(out[2]! - -0.5) < 1e-4);
    assert.equal(out.length, samples.length);
  } finally {
    restore();
  }
});

test("synthesize surfaces server errors", async () => {
  const restore = mockFetch(() => new Response("boom", { status: 500 }));
  try {
    const backend = new KokoroHttpBackend("http://localhost:8880");
    await assert.rejects(
      backend.synthesize("hi", { voice: "af_heart", speed: 1 }),
      /Kokoro server returned 500: boom/,
    );
  } finally {
    restore();
  }
});

test("synthesize rejects immediately when the signal is already aborted", async () => {
  let called = 0;
  const restore = mockFetch(() => {
    called++;
    return new Response(float32ToWav(new Float32Array([0]), 24000), { status: 200 });
  });
  try {
    const backend = new KokoroHttpBackend("http://localhost:8880");
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(backend.synthesize("hi", { voice: "af_heart", speed: 1, signal: controller.signal }));
    assert.equal(called, 0);
  } finally {
    restore();
  }
});

test("wavToFloat32 rejects non-WAV payloads", () => {
  assert.throws(() => wavToFloat32(Buffer.from("not a wav file at all, really not")), /non-WAV/);
});
