import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { runOnboarding } from "../src/onboarding.js";
import { readSettings } from "../src/settings.js";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";

function createMockCtx(opts: {
  selectAnswers?: Array<string | undefined>;
  inputAnswers?: Array<string | undefined>;
}) {
  const selectQueue = [...(opts.selectAnswers ?? [])];
  const inputQueue = [...(opts.inputAnswers ?? [])];
  const notifyCalls: Array<{ msg: string; level?: string }> = [];
  const ctx = {
    mode: "tui",
    hasUI: true,
    ui: {
      notify: (msg: string, level?: string) => notifyCalls.push({ msg, level }),
      select: async (_title: string, _options: string[]) => selectQueue.shift(),
      input: async (_title: string, _placeholder?: string) => inputQueue.shift(),
      confirm: async () => false,
    },
  } as unknown as ExtensionContext;
  return { ctx, notifyCalls };
}

async function withAgentDir<T>(fn: () => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "pi-speak-onboarding-"));
  const original = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = dir;
  try {
    return await fn();
  } finally {
    process.env.PI_CODING_AGENT_DIR = original;
    await rm(dir, { recursive: true, force: true });
  }
}

test("onboarding remote backend asks for URL and persists http settings", async () => {
  await withAgentDir(async () => {
    const { ctx } = createMockCtx({
      selectAnswers: ["Remote Kokoro server (HTTP API)"],
      inputAnswers: ["http://localhost:8880"],
    });
    const settings = await runOnboarding(ctx);
    assert.ok(settings);
    assert.equal(settings.backend.type, "kokoro-http");
    assert.deepEqual(readSettings && (await readSettings()).settings?.backend, {
      type: "kokoro-http",
      url: "http://localhost:8880/",
    });
    assert.equal((await readSettings()).settings?.model, undefined);
  });
});

test("onboarding retries after an invalid URL", async () => {
  await withAgentDir(async () => {
    const { ctx, notifyCalls } = createMockCtx({
      selectAnswers: ["Remote Kokoro server (HTTP API)"],
      inputAnswers: ["not a url", "http://192.168.1.5:8880"],
    });
    const settings = await runOnboarding(ctx);
    assert.ok(settings);
    assert.deepEqual(settings.backend, { type: "kokoro-http", url: "http://192.168.1.5:8880/" });
    assert.ok(notifyCalls.some((n) => n.level === "error" && n.msg.includes("Invalid URL")));
  });
});

test("onboarding cancel at backend choice returns undefined", async () => {
  await withAgentDir(async () => {
    const { ctx } = createMockCtx({ selectAnswers: [undefined] });
    const settings = await runOnboarding(ctx);
    assert.equal(settings, undefined);
    assert.equal((await readSettings()).settings, undefined);
  });
});

test("onboarding local choice falls through to model selection", async () => {
  await withAgentDir(async () => {
    const { ctx } = createMockCtx({
      selectAnswers: ["Local model (download from Hugging Face)", undefined], // cancel model select
    });
    const settings = await runOnboarding(ctx);
    assert.equal(settings, undefined);
  });
});
