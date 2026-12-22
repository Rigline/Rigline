/**
 * context-meter against the real bundle: its built output and manifest, the host asking the fake
 * extension for the context's usage (D121), and records pushed down the app's channel.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import type { AppModels } from "../src/page.ts";
import type { FixturePlugin } from "../src/payload.ts";
import { harnessSkipReason, register, HARNESS_VERSION as VERSION } from "../src/suite.ts";

const PLUGINS = new URL("../../../plugins/", import.meta.url);

const PERCENT = '[data-rigline-element="context-meter/percent"] .rigline-ui-pill';
const WINDOW = '[data-rigline-element="context-meter/window"] .rigline-ui-pill';
const BAR = '[data-rigline-element="context-meter/bar"] [role="meter"]';

const EFFORT = { supportsEffort: true, supportedEffortLevels: ["medium", "xhigh"] };
const ON_OPUS: AppModels = {
  list: [
    { value: "opus", displayName: "Opus", description: "Most capable", ...EFFORT },
    { value: "sonnet", displayName: "Sonnet", description: "Everyday tasks", ...EFFORT },
  ],
  setting: "opus",
  effort: "xhigh",
};
const FAVOURITES = [
  { model: "opus", effort: "xhigh" },
  { model: "sonnet", effort: "medium" },
];

function loadPlugin(name: string): { plugin: FixturePlugin | null; reason: string | null } {
  try {
    const manifest = JSON.parse(readFileSync(new URL(`${name}/rigline.json`, PLUGINS), "utf8"));
    return {
      plugin: {
        name,
        manifest: { surfaces: manifest.surfaces, uses: manifest.uses, elements: manifest.elements },
        source: readFileSync(fileURLToPath(new URL(`${name}/dist/index.js`, PLUGINS)), "utf8"),
      },
      reason: null,
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return {
      plugin: null,
      reason: `plugins/${name}/dist/index.js is missing - run "pnpm build" first (${message})`,
    };
  }
}

/** One CLI record down the app's channel. */
function pushRecord(page: Page, message: unknown): Promise<void> {
  return page.evaluate((m) => {
    const harness = (window as unknown as { __harness?: { pushRecord: (m: unknown) => void } })
      .__harness;
    if (!harness) throw new Error("harness missing");
    harness.pushRecord(m);
  }, message);
}

function waitForPercent(page: Page, text: string): Promise<unknown> {
  return page.waitForFunction(
    ({ selector, text }) => document.querySelector(selector)?.textContent === text,
    { selector: PERCENT, text },
  );
}

function asks(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      (
        window as unknown as { __harness: { sent: { request?: { type?: string } }[] } }
      ).__harness.sent.filter((m) => m.request?.type === "get_context_usage").length,
  );
}

function waitForAsks(page: Page, count: number): Promise<unknown> {
  return page.waitForFunction(
    (count) =>
      (
        window as unknown as { __harness: { sent: { request?: { type?: string } }[] } }
      ).__harness.sent.filter((m) => m.request?.type === "get_context_usage").length === count,
    count,
  );
}

const messageStart = (id: string, input: number) => ({
  type: "stream_event",
  event: {
    type: "message_start",
    message: { id, model: "claude-opus-5-5", usage: { input_tokens: input, output_tokens: 1 } },
  },
});

const skipReason = await harnessSkipReason(VERSION);
const { plugin, reason: buildReason } = skipReason
  ? { plugin: null, reason: null }
  : loadPlugin("context-meter");
const skip = skipReason ?? buildReason;

describe.skipIf(skip !== null)(
  `context-meter against the real bundle${skip ? ` (${skip})` : ""}`,
  () => {
    const boot = register(VERSION);

    it("asks at launch and after the first reading, places the elements, follows the stream, and asks again after a compaction", async () => {
      const booted = await boot({ plugins: [plugin as FixturePlugin] });
      try {
        // This first reading has missed under load with no cause found, so a miss says what the
        // host sent and what the page shows.
        await waitForPercent(booted.page, "15%").catch(async (e) => {
          const d = await booted.diagnostics();
          const sent = (await booted.sent()).map((m) => m.request?.type ?? m.type);
          const shown = await booted.page.evaluate(
            (selector) => document.querySelector(selector)?.outerHTML ?? "nothing",
            PERCENT,
          );
          throw new Error(
            `${e instanceof Error ? e.message : e}\nasked ${d.asked}; errors ${JSON.stringify(d.errors)}; ` +
              `sent ${sent.join(", ")}; the percentage is ${shown}`,
          );
        });

        const placed = await booted.page.evaluate(
          ({ percent, windowPill, bar }) => {
            const p = document.querySelector(percent);
            const w = document.querySelector(windowPill);
            return {
              percentInFooter: p?.closest(".inputFooter_gGYT1w") !== null,
              windowAfterPercent:
                p !== null &&
                w !== null &&
                (p.compareDocumentPosition(w) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
              window: w?.textContent ?? null,
              barInRow:
                document.querySelector(bar)?.closest('[data-rigline-zone="rigRow"]') !== null,
              barValue: document.querySelector(bar)?.getAttribute("aria-valuenow") ?? null,
            };
          },
          { percent: PERCENT, windowPill: WINDOW, bar: BAR },
        );
        expect(placed).toEqual({
          percentInFooter: true,
          windowAfterPercent: true,
          window: "200k",
          barInRow: true,
          barValue: "15",
        });
        expect(await asks(booted.page)).toBe(1);

        // The fake's answer is fixed, so the first reading agrees with it: the ask it sets off
        // would otherwise replace the reading with the answer's count.
        await pushRecord(booted.page, messageStart("msg_first", 24_000));
        await waitForAsks(booted.page, 2);
        await pushRecord(booted.page, messageStart("msg_meter", 120_000));
        await waitForPercent(booted.page, "75%");
        const title = await booted.page.evaluate(
          (selector) => document.querySelector<HTMLElement>(selector)?.title ?? "",
          PERCENT,
        );
        expect(title).toContain("75% of the way to auto-compact");

        await pushRecord(booted.page, {
          type: "system",
          subtype: "compact_boundary",
          compact_metadata: { trigger: "manual" },
        });
        await waitForPercent(booted.page, "15%");
        expect(await asks(booted.page)).toBe(3);

        const d = await booted.diagnostics();
        expect(d.plugins).toContainEqual({ name: "context-meter", status: "loaded" });
        expect(d.asked).toBe(3);
        expect(d.errors).toEqual([]);
        expect(booted.consoleErrors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("asks again as soon as a model is picked, before any turn", async () => {
      const favourites = loadPlugin("model-favourites");
      const booted = await boot({
        plugins: [plugin as FixturePlugin, favourites.plugin as FixturePlugin],
        appModels: ON_OPUS,
        settings: { "model-favourites": { favourites: FAVOURITES } },
      });
      try {
        await waitForPercent(booted.page, "15%");
        expect(await asks(booted.page)).toBe(1);
        await booted.page
          .locator('[data-rigline-element="model-favourites/favourites"] .rigline-ui-pill')
          .filter({ hasText: "Sonnet" })
          .click();
        await waitForAsks(booted.page, 2);

        const sent = (await booted.sent()).map((m) => m.request?.type);
        expect(sent.lastIndexOf("get_context_usage")).toBeGreaterThan(sent.indexOf("set_model"));
        expect((await booted.diagnostics()).errors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);
  },
);
