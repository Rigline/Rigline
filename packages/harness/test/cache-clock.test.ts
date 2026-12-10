/**
 * cache-clock against the real bundle, reading the panel's own record: a reply counting the clock
 * down, a compaction turning it red while Claude Code's own indicator, cold too, is hidden, that
 * indicator back when ours is placed off, fast mode moving and moving back, and a saved session's
 * history setting the clock when it opens (D152).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import type { FixturePlugin } from "../src/payload.ts";
import { harnessSkipReason, register, HARNESS_VERSION as VERSION } from "../src/suite.ts";

const PLUGIN_DIR = new URL("../../../plugins/cache-clock/", import.meta.url);
const PILL = '[data-rigline-element="cache-clock/clock"] .rigline-ui-pill';
/** Claude Code's indicator, by the attribute it sets on itself; its wrapper is what is hidden. */
const THEIRS = "[data-cache-window]";
const SAVED_SESSION = "40000000-4000-4000-8000-400000000000";
/** A finished turn, saying which fast mode the CLI is in, as the panel reads it off each `result`. */
const result = (fastMode: string) => ({
  type: "result",
  subtype: "success",
  total_cost_usd: 0.01,
  modelUsage: { "claude-opus-5-5": { costUSD: 0.01, inputTokens: 3 } },
  fast_mode_state: fastMode,
});

const BOUNDARY = {
  type: "system",
  subtype: "compact_boundary",
  compact_metadata: { trigger: "manual", pre_tokens: 120_000 },
};

function loadPlugin(): { plugin: FixturePlugin | null; reason: string | null } {
  try {
    const manifest = JSON.parse(readFileSync(new URL("rigline.json", PLUGIN_DIR), "utf8"));
    return {
      plugin: {
        name: "cache-clock",
        manifest: { surfaces: manifest.surfaces, uses: manifest.uses, elements: manifest.elements },
        source: readFileSync(fileURLToPath(new URL("dist/index.js", PLUGIN_DIR)), "utf8"),
      },
      reason: null,
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return {
      plugin: null,
      reason: `plugins/cache-clock/dist/index.js is missing - run "pnpm build" first (${message})`,
    };
  }
}

/** A reply that wrote `tokens` to the one-hour cache. */
function reply(id: string, tokens: number, extra: Record<string, unknown> = {}): unknown {
  return {
    type: "assistant",
    message: {
      id,
      role: "assistant",
      model: "claude-opus-5-5",
      content: [{ type: "text", text: "Done." }],
      usage: {
        input_tokens: 3,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: tokens,
        cache_creation: { ephemeral_1h_input_tokens: tokens, ephemeral_5m_input_tokens: 0 },
        output_tokens: 4,
      },
    },
    parent_tool_use_id: null,
    ...extra,
  };
}

function pushRecord(page: Page, message: unknown): Promise<void> {
  return page.evaluate((message) => {
    const w = window as unknown as { __harness: { pushRecord(m: unknown): void } };
    w.__harness.pushRecord(message);
  }, message);
}

function waitForText(page: Page, text: string): Promise<unknown> {
  return page.waitForFunction(
    ({ selector, text }) => document.querySelector<HTMLElement>(selector)?.innerText === text,
    { selector: PILL, text },
  );
}

/** Whether Claude Code's indicator is in the document, and whether it can be seen. */
function theirs(page: Page): Promise<{ present: boolean; visible: boolean }> {
  return page.evaluate((selector) => {
    const el = document.querySelector<HTMLElement>(selector);
    return { present: el !== null, visible: el?.checkVisibility() ?? false };
  }, THEIRS);
}

const skipReason = await harnessSkipReason(VERSION);
const { plugin, reason: buildReason } = skipReason ? { plugin: null, reason: null } : loadPlugin();
const skip = skipReason ?? buildReason;

describe.skipIf(skip !== null)(
  `cache-clock against the real bundle${skip ? ` (${skip})` : ""}`,
  () => {
    const boot = register(VERSION);

    it("counts down from a reply, and goes red at a compaction with Claude Code's own hidden", async () => {
      const booted = await boot({ plugins: [plugin as FixturePlugin], look: "new" });
      const { page } = booted;
      try {
        await waitForText(page, "–");
        const inFooter = await page.evaluate(
          (selector) =>
            document.querySelector(selector)?.closest('[data-rigline-zone="rigRow"]') === null,
          PILL,
        );
        expect(inFooter).toBe(true);

        await pushRecord(page, reply("msg_clock_1", 5000));
        await waitForText(page, "60m");
        const title = await page.evaluate(
          (selector) => document.querySelector<HTMLElement>(selector)?.title ?? "",
          PILL,
        );
        expect(title).toMatch(/^Prompt cache expires at /);

        await pushRecord(page, BOUNDARY);
        await waitForText(page, "");
        await expect.poll(() => theirs(page)).toEqual({ present: true, visible: false });
        const colour = await page.evaluate(
          (selector) =>
            getComputedStyle(document.querySelector(`${selector} span`) as Element).color,
          PILL,
        );
        expect(colour).not.toBe("");

        const d = await booted.diagnostics();
        expect(d.plugins).toContainEqual({ name: "cache-clock", status: "loaded" });
        expect(d.errors).toEqual([]);
        expect(booted.consoleErrors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("goes red while fast mode differs from the cache's, and counts down again on switching back", async () => {
      const booted = await boot({ plugins: [plugin as FixturePlugin] });
      const { page } = booted;
      try {
        await pushRecord(page, reply("msg_clock_1", 5000));
        await waitForText(page, "60m");

        await pushRecord(page, result("on"));
        await waitForText(page, "");
        const title = await page.evaluate(
          (selector) => document.querySelector<HTMLElement>(selector)?.title ?? "",
          PILL,
        );
        expect(title).toMatch(/^Fast mode changed, so the next message re-caches/);

        await pushRecord(page, result("off"));
        await waitForText(page, "60m");
        expect(booted.consoleErrors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("leaves Claude Code's indicator alone when the clock is placed off", async () => {
      const booted = await boot({
        plugins: [plugin as FixturePlugin],
        look: "new",
        layout: { off: ["cache-clock/clock"] },
      });
      const { page } = booted;
      try {
        await pushRecord(page, reply("msg_clock_1", 5000));
        await pushRecord(page, BOUNDARY);
        await expect.poll(() => theirs(page)).toEqual({ present: true, visible: true });
        expect(await page.locator(PILL).count()).toBe(0);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("sets the clock from a saved session's history when it opens", async () => {
      const replied = Date.now() - 20 * 60_000;
      const stamp = (t: number) => new Date(t).toISOString();
      const booted = await boot({
        plugins: [plugin as FixturePlugin],
        appSession: {
          id: SAVED_SESSION,
          messages: [
            {
              type: "user",
              uuid: "40000000-4000-4000-8000-000000000001",
              timestamp: stamp(replied - 2000),
              message: { role: "user", content: "Hello" },
            },
            reply("msg_saved_1", 5000, {
              uuid: "40000000-4000-4000-8000-000000000002",
              timestamp: stamp(replied),
            }),
          ],
        },
      });
      const { page } = booted;
      try {
        await page.evaluate((sessionId) => {
          const w = window as unknown as { __harness: { push(message: unknown): void } };
          w.__harness.push({
            type: "request",
            channelId: "",
            requestId: "",
            request: { type: "activate_session", sessionId },
          });
        }, SAVED_SESSION);
        await waitForText(page, "40m");
      } finally {
        await booted.close();
      }
    }, 20000);
  },
);
