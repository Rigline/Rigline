/**
 * The host kernel's own DOM behaviour against the real webview bundle, headless, no VS Code: the
 * third verification tier docs/host.md's "Verification" section names. Each first-party plugin has
 * its own file beside this one; what is here is the kernel, through fixture plugins small enough to
 * read in one screen.
 *
 * Skips with a reason, rather than failing, when the corpus snapshot or a launchable Chromium is
 * absent, so a fresh clone without either is not blocked. The scaffolding is in src/suite.ts.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { bundledDir, harvestReact } from "@rigline/core";
import { EMPTY_DECLARATIONS } from "@rigline/plugin-api/internal";
import { describe, expect, it, vi } from "vitest";
import type { FixturePlugin } from "../src/payload.ts";
import { harnessSkipReason, register, HARNESS_VERSION as VERSION } from "../src/suite.ts";

interface ToolsWindow {
  readonly __harness?: { readonly push: (message: unknown) => void };
  readonly __tools?: {
    readonly uses: readonly string[];
    readonly results: readonly Record<string, unknown>[];
  };
}

interface SurvivorWindow {
  readonly __survivor?: {
    readonly sessions: number;
    readonly threw: string | null;
    readonly clicks: number;
    readonly builds: number;
    readonly node?: Element;
  };
  readonly __detach?: () => void;
}

interface GestureWindow {
  readonly __gesture?: {
    readonly supported: boolean;
    readonly activationAtSetup: boolean | null;
    readonly activationInTimer: boolean | null;
    readonly trustedFromClick: boolean | null;
    readonly trustedFromScript: boolean | null;
    readonly phaseInHandler: number | null;
    readonly phaseAfterDispatch: number | null;
    readonly forgedReadsTrue: boolean | null;
    readonly forgeThrew: boolean | null;
    readonly forgedDesc: Record<string, unknown> | null;
    readonly realDesc: Record<string, unknown> | null;
  };
}

interface ChoiceWindow {
  readonly __harness?: { readonly push: (message: unknown) => void };
  readonly __choice?: {
    /** Read in `setup`, before anything has been clicked. */
    readonly activeAtSetup: boolean | null;
    readonly forgeThrew: boolean;
    readonly forgedReads: boolean | null;
    readonly synthetic: string | null;
    readonly clicked: string | null;
  };
}

interface ModelsWindow {
  readonly __harness?: { readonly push: (message: unknown) => void };
  readonly __models?: {
    readonly calls: number;
    readonly models: readonly { readonly value: string; readonly supportsEffort: boolean }[];
    readonly unavailable: readonly string[];
    readonly current: string | null;
    readonly setting: string | null;
    readonly effort: string | null;
  };
}

/** What the fake host offers, for the cases that read or change the model. */
const KERNEL_MODELS = [
  {
    value: "opus",
    resolvedModel: "claude-opus-5-5",
    displayName: "Opus",
    description: "Most capable for complex work",
    supportsEffort: true,
    supportedEffortLevels: ["medium", "high"],
  },
  {
    value: "haiku",
    resolvedModel: "claude-haiku-5-5",
    displayName: "Haiku",
    description: "Fastest for quick answers",
  },
];

const SAVED_SESSION = "30000000-3000-4000-8000-300000000000";
const SAVED_FROM = Date.parse("2026-11-01T09:00:00.000Z");
const SAVED_RECORDS = 120;

/**
 * A saved transcript past the host's framing threshold, a prompt and an answer a minute apart, each
 * row's text naming its record so the row can be matched to the time that record carries.
 */
function savedTranscript(): unknown[] {
  const padding = "x".repeat(1200);
  return Array.from({ length: SAVED_RECORDS }, (_, i) => {
    const uuid = `30000000-3000-4000-8000-${String(i + 1).padStart(12, "0")}`;
    const timestamp = new Date(SAVED_FROM + i * 60_000).toISOString();
    const text = `saved record ${i} ${padding}`;
    return i % 2 === 0
      ? { type: "user", uuid, timestamp, message: { role: "user", content: text } }
      : {
          type: "assistant",
          uuid,
          timestamp,
          message: { id: `msg_saved_${i}`, role: "assistant", content: [{ type: "text", text }] },
        };
  });
}

interface SettingsWindow {
  readonly __settings?: {
    readonly own: Record<string, unknown>;
    readonly frozen: boolean;
    readonly deeplyFrozen: boolean;
    readonly threw: string | null;
  };
  readonly __bystander?: {
    readonly settings: Record<string, unknown>;
    readonly frozen: boolean;
  };
}

interface FixtureWindow {
  readonly __staleImported?: boolean;
  readonly __optional?: {
    readonly anchor: string | null;
    readonly cls: string | null;
    readonly watched: number;
    readonly threw: string | null;
  };
}

const skipReason = await harnessSkipReason(VERSION);

const mounterPlugin: FixturePlugin = {
  name: "mounter",
  manifest: { uses: { anchors: ["modelPill"], mount: true } },
  source: `export default { setup(ctx) {
    ctx.watch("modelPill", (el) => ctx.mountAfter(el, () => {
      const s = document.createElement("span");
      s.className = "harness-badge";
      s.textContent = "H";
      return s;
    }));
  } };`,
};

describe.skipIf(skipReason !== null)(
  `webview kernel against the real bundle${skipReason ? ` (${skipReason})` : ""}`,
  () => {
    const boot = register(VERSION);

    it("boots the real bundle with the pre and post hooks wired", async () => {
      const booted = await boot();
      try {
        console.log(
          `[harness] boot to .modelPill_gGYT1w: ${booted.bootMs.toFixed(0)}ms, ` +
            `then to the kernel's seal: ${booted.kernelMs.toFixed(0)}ms`,
        );
        const d = await booted.diagnostics();
        expect(d.acquireWrapped).toBe(true);
        expect(d.acquireCalled).toBe(true);
        expect(d.outboundCount).toBeGreaterThan(0);
        expect(d.inboundCount).toBeGreaterThan(0);
        expect(d.bufferSealed).toBe(true);
        expect(d.identifiersFor).toBe(VERSION);
        expect(d.errors).toEqual([]);
        expect(d.react.version).toMatch(/^18\./);
        expect(d.react.hook).toBe("installed");
        expect(booted.consoleErrors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("mounts a decoration after an anchor, attributed and placed as its sibling", async () => {
      const booted = await boot({ plugins: [mounterPlugin] });
      try {
        await booted.page.waitForSelector(".harness-badge");
        const info = await booted.page.evaluate(() => {
          const badge = document.getElementsByClassName("harness-badge")[0] ?? null;
          // The picker, by the same selector the anchor resolves to: asking for the first element
          // with the class would agree with a wrongly-anchored mount as readily as a right one.
          const pill = document.querySelector('.modelPill_gGYT1w[role="combobox"]');
          return {
            mountAttr: badge?.getAttribute("data-rigline-mount") ?? null,
            isNextSibling: pill !== null && pill.nextElementSibling === badge,
          };
        });
        expect(info.mountAttr).toBe("mounter");
        expect(info.isNextSibling).toBe(true);

        const d = await booted.diagnostics();
        expect(d.plugins).toContainEqual({ name: "mounter", status: "loaded" });
        expect(booted.consoleErrors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("refuses an anchor a plugin never declared, without disturbing another plugin's mount", async () => {
      const undeclaredPlugin: FixturePlugin = {
        name: "undeclared",
        manifest: { uses: {} },
        source: `export default { setup(ctx) { ctx.anchor("modelPill"); } };`,
      };
      const booted = await boot({ plugins: [mounterPlugin, undeclaredPlugin] });
      try {
        await booted.page.waitForSelector(".harness-badge");
        const d = await booted.diagnostics();
        const undeclaredStatus = d.plugins.find((p) => p.name === "undeclared");
        const mounterStatus = d.plugins.find((p) => p.name === "mounter");
        expect(undeclaredStatus?.status).toBe("error");
        expect(undeclaredStatus?.reason).toMatch(/never declared/);
        expect(mounterStatus?.status).toBe("loaded");
      } finally {
        await booted.close();
      }
    }, 20000);

    it("seals acquireVsCodeApi before plugins load, and the app still posts after", async () => {
      const acquirer: FixturePlugin = {
        name: "acquirer",
        manifest: { uses: {} },
        source: `export default { setup() { globalThis.acquireVsCodeApi(); } };`,
      };
      const booted = await boot({ plugins: [acquirer, mounterPlugin] });
      try {
        await booted.page.waitForSelector(".harness-badge");
        const d = await booted.diagnostics();
        const acquirerStatus = d.plugins.find((p) => p.name === "acquirer");
        expect(acquirerStatus?.status).toBe("error");
        expect(acquirerStatus?.reason).toMatch(/already been acquired/);
        expect(d.plugins.find((p) => p.name === "mounter")?.status).toBe("loaded");

        const before = d.outboundCount;
        await booted.page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await booted.page.waitForFunction(
          (n) =>
            (window as unknown as { __rigline: { diagnostics: { outboundCount: number } } })
              .__rigline.diagnostics.outboundCount > n,
          before,
        );
      } finally {
        await booted.close();
      }
    }, 20000);

    it("refuses a plugin naming an identifier gone from this version, and never imports it", async () => {
      const stalePlugin: FixturePlugin = {
        name: "stale",
        manifest: { uses: { classes: { ZZZZZZ: ["nothing"] } } },
        source: `window.__staleImported = true;
export default { setup() {} };`,
      };
      const booted = await boot({ plugins: [stalePlugin] });
      try {
        const d = await booted.diagnostics();
        const status = d.plugins.find((p) => p.name === "stale");
        expect(status?.status).toBe("refused");
        expect(status?.reason).toBe('unknown module "ZZZZZZ"');
        const imported = await booted.page.evaluate(
          () => (window as unknown as FixtureWindow).__staleImported,
        );
        expect(imported).toBeUndefined();
      } finally {
        await booted.close();
      }
    }, 20000);

    it("places a plugin's stylesheet, stamped with its name, and takes it away on teardown", async () => {
      const styler: FixturePlugin = {
        name: "styler",
        manifest: { uses: { style: true } },
        source: `export default { setup(ctx) {
    window.__styleOff = ctx.style(".harness-mine{color:red}");
  } };`,
      };
      const booted = await boot({ plugins: [styler] });
      const sheets = () =>
        booted.page.evaluate(
          () => document.querySelectorAll('style[data-rigline-style="styler"]').length,
        );
      try {
        expect(await sheets()).toBe(1);
        await booted.page.evaluate(() =>
          (window as unknown as { __styleOff: () => void }).__styleOff(),
        );
        expect(await sheets()).toBe(0);
        const d = await booted.diagnostics();
        expect(d.plugins).toContainEqual({ name: "styler", status: "loaded" });
      } finally {
        await booted.close();
      }
    }, 20000);

    it("disables a plugin whose stylesheet names a class it did not declare, and places nothing", async () => {
      const sneaky: FixturePlugin = {
        name: "sneaky",
        manifest: { uses: { style: true } },
        source: `export default { setup(ctx) { ctx.style(".modelPill_gGYT1w{outline:1px solid red}"); } };`,
      };
      const attribute: FixturePlugin = {
        name: "attribute",
        manifest: { uses: { style: true } },
        source: `export default { setup(ctx) { ctx.style('[class*="modelPill"]{outline:0}'); } };`,
      };
      const importer: FixturePlugin = {
        name: "importer",
        manifest: { uses: { style: true } },
        source: `export default { setup(ctx) { ctx.style("@import url(theme.css); .mine{}"); } };`,
      };
      const booted = await boot({ plugins: [sneaky, attribute, importer, mounterPlugin] });
      try {
        await booted.page.waitForSelector(".harness-badge");
        const d = await booted.diagnostics();
        const status = (name: string) => d.plugins.find((p) => p.name === name);
        expect(status("sneaky")?.status).toBe("error");
        expect(status("sneaky")?.reason).toContain(".modelPill_gGYT1w");
        expect(status("sneaky")?.reason).toContain('anchor "modelPill"');
        expect(status("attribute")?.status).toBe("error");
        expect(status("attribute")?.reason).toContain('[class*="modelPill"]');
        expect(status("importer")?.status).toBe("error");
        expect(status("importer")?.reason).toContain("@import");
        expect(status("mounter")?.status).toBe("loaded");
        // Theirs only: the shell adds a style of its own whenever it finishes loading.
        const placed = await booted.page.evaluate(
          () =>
            document.querySelectorAll(
              ["sneaky", "attribute", "importer"]
                .map((name) => `style[data-rigline-style="${name}"]`)
                .join(","),
            ).length,
        );
        expect(placed).toBe(0);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("disables a plugin that catches its own refusal, and undoes what it registers after", async () => {
      // The throw alone would leave it loaded and silent, and whatever it went on to mount would
      // outlive the disable (D15).
      const catcher: FixturePlugin = {
        name: "catcher",
        manifest: { uses: { style: true, mount: true, anchors: ["modelPill"] } },
        source: `export default { setup(ctx) {
    try { ctx.style(".message_07S1Yg{}"); } catch {}
    ctx.watch("modelPill", (el) => ctx.mountAfter(el, () => {
      const s = document.createElement("span");
      s.className = "harness-leak";
      return s;
    }));
  } };`,
      };
      const booted = await boot({ plugins: [catcher, mounterPlugin] });
      try {
        await booted.page.waitForSelector(".harness-badge");
        const d = await booted.diagnostics();
        const status = d.plugins.find((p) => p.name === "catcher");
        expect(status?.status).toBe("error");
        expect(status?.reason).toContain(".message_07S1Yg");
        const leaked = await booted.page.evaluate(
          () => document.getElementsByClassName("harness-leak").length,
        );
        expect(leaked).toBe(0);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("places a stylesheet naming only classes the plugin declared", async () => {
      const raw: FixturePlugin = {
        name: "raw",
        manifest: { uses: { style: true, classes: { gGYT1w: ["modelPill"] } } },
        source: `export default { setup(ctx) {
    ctx.style("." + ctx.cls("gGYT1w", "modelPill") + " .harness-mine{color:red}");
  } };`,
      };
      // The shape time-marks uses: a declared anchor's class, scoped to the plugin's own node.
      const scoped: FixturePlugin = {
        name: "scoped",
        manifest: { uses: { style: true, anchors: ["transcriptRow"] } },
        source: `export default { setup(ctx) {
    ctx.style("." + ctx.anchor("transcriptRow") + ":has(> .harness-mine){padding-top:4px}");
  } };`,
      };
      const booted = await boot({ plugins: [raw, scoped] });
      try {
        const d = await booted.diagnostics();
        expect(d.plugins).toContainEqual({ name: "raw", status: "loaded" });
        expect(d.plugins).toContainEqual({ name: "scoped", status: "loaded" });
      } finally {
        await booted.close();
      }
    }, 20000);

    it("disables a plugin reading a member of ctx this release lacks, wherever it reads it", async () => {
      // What a plugin written for a later 1.x meets on this one (D109).
      const eager: FixturePlugin = {
        name: "eager",
        manifest: {},
        source: `export default { setup(ctx) { ctx.selector("modelPill"); } };`,
      };
      const later: FixturePlugin = {
        name: "later",
        manifest: {},
        source: `export default { setup(ctx) {
    setTimeout(() => {
      try { ctx.optional.selector("modelPill"); } catch {}
      window.__later = true;
    }, 0);
  } };`,
      };
      const detecting: FixturePlugin = {
        name: "detecting",
        manifest: {},
        source: `export default { setup(ctx) {
    window.__detected = "selector" in ctx || "selector" in ctx.optional || !("surface" in ctx);
  } };`,
      };
      const booted = await boot({ plugins: [eager, later, detecting] });
      try {
        await booted.page.waitForFunction(
          () => (window as unknown as { __later?: boolean }).__later === true,
        );
        const d = await booted.diagnostics();
        const status = (name: string) => d.plugins.find((p) => p.name === name);
        expect(status("eager")?.status).toBe("error");
        expect(status("eager")?.reason).toContain("ctx.selector is not in this Rigline");
        expect(status("later")?.status).toBe("error");
        expect(status("later")?.reason).toContain("ctx.optional.selector is not in this Rigline");
        expect(d.plugins).toContainEqual({ name: "detecting", status: "loaded" });
        const detected = await booted.page.evaluate(
          () => (window as unknown as { __detected?: boolean }).__detected,
        );
        expect(detected).toBe(false);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("disables a plugin whose setup returns a promise, saying why", async () => {
      const promising: FixturePlugin = {
        name: "promising",
        manifest: {},
        source: `export default { async setup() { await null; throw new Error("too late"); } };`,
      };
      const booted = await boot({ plugins: [promising, mounterPlugin] });
      try {
        await booted.page.waitForSelector(".harness-badge");
        const d = await booted.diagnostics();
        const status = d.plugins.find((p) => p.name === "promising");
        expect(status?.status).toBe("error");
        expect(status?.reason).toContain("setup() returned a promise");
      } finally {
        await booted.close();
      }
    }, 20000);

    it("gives up on an import that never finishes, and loads the plugins after it", async () => {
      // Ten real seconds: `boot` waits on the seal, which is what the timeout releases.
      const stalling: FixturePlugin = {
        name: "stalling",
        manifest: {},
        source: `await new Promise(() => {});
export default { setup() {} };`,
      };
      const booted = await boot({ plugins: [stalling, mounterPlugin] });
      try {
        await booted.page.waitForSelector(".harness-badge");
        await booted.page.waitForSelector(".rigline-pill");
        const d = await booted.diagnostics();
        const status = d.plugins.find((p) => p.name === "stalling");
        expect(status?.status).toBe("error");
        expect(status?.reason).toBe("import did not finish within 10s");
        expect(d.plugins).toContainEqual({ name: "mounter", status: "loaded" });
      } finally {
        await booted.close();
      }
    }, 30000);

    it("decorates transcript rows with a real time once the pushed messages land", async () => {
      const timerPlugin: FixturePlugin = {
        name: "timer",
        manifest: { uses: { transcript: true } },
        source: `export default { setup(ctx) {
    ctx.decorateTranscript((entry) => {
      const d = document.createElement("i");
      d.className = "harness-time";
      d.textContent = entry.at === null ? "?" : "t";
      return d;
    });
  } };`,
      };
      const booted = await boot({ plugins: [timerPlugin] });
      try {
        // The fake host pushes one user and one assistant io_message down launch_claude's
        // channel shortly after boot (src/page.ts); wait for both rows and their decoration.
        await booted.page.waitForFunction(() => {
          const rows = [...document.getElementsByClassName("message_07S1Yg")];
          return (
            rows.length === 2 &&
            rows.every((row) => row.getElementsByClassName("harness-time").length === 1)
          );
        });

        const rows = await booted.page.evaluate(() =>
          [...document.getElementsByClassName("message_07S1Yg")].map(
            (row) => row.getElementsByClassName("harness-time")[0]?.textContent ?? null,
          ),
        );
        expect(rows).toEqual(["t", "t"]);

        const d = await booted.diagnostics();
        expect(d.transcript.timed).toBe(2);
        // Every candidate the selector found was identified: the shortfall that reads as a row the
        // app never rendered, and went uncounted until it was a third of a live transcript (D134).
        expect(d.transcript.rows).toBe(d.transcript.entries);
        expect(booted.consoleErrors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("times a reopened session's rows from a load the host sends in frames (D151)", async () => {
      const stamper: FixturePlugin = {
        name: "stamper",
        manifest: { uses: { transcript: true } },
        source: `export default { setup(ctx) {
    ctx.decorateTranscript((entry) => {
      const d = document.createElement("i");
      d.className = "harness-at";
      d.dataset.at = entry.at === null ? "" : String(entry.at);
      return d;
    });
  } };`,
      };
      const booted = await boot({
        plugins: [stamper],
        appSession: { id: SAVED_SESSION, messages: savedTranscript() },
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
        const saved = () =>
          page.evaluate(() =>
            [...document.getElementsByClassName("message_07S1Yg")].flatMap((row) => {
              const record = /saved record (\d+) /.exec(row.textContent ?? "")?.[1];
              const at = row.querySelector<HTMLElement>(".harness-at")?.dataset.at;
              return record === undefined ? [] : [{ record: Number(record), at }];
            }),
          );
        await expect
          .poll(
            async () => {
              const rows = await saved();
              return rows.length === SAVED_RECORDS && rows.every((r) => r.at !== undefined);
            },
            { timeout: 10000 },
          )
          .toBe(true);

        // Each row's own record's time, which only the load carries.
        const wrong = (await saved()).filter(
          (r) => r.at !== String(SAVED_FROM + r.record * 60_000),
        );
        expect(wrong).toEqual([]);
        // Sent as the host sends it: the envelope, then three slices of fifty.
        const framed = await page.evaluate(
          () => (window as unknown as { __harness: { framed: number[] } }).__harness.framed,
        );
        expect(framed).toEqual([4]);
        const d = await booted.diagnostics();
        expect(d.transcript.timed).toBe(d.transcript.rows);
        expect(d.transcript.rows).toBe(d.transcript.entries);
        expect(d.errors).toEqual([]);
        expect(booted.consoleErrors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 30000);

    it("identifies a row React reused for a different message by the message it now shows", async () => {
      // The record completing a streamed response takes over the streamed row's element, whether
      // rows are keyed by index, API message id or block index (D22). React writes an element's
      // fiber only when it creates it, so a stale read reports the old message, and its time, on
      // the new one (P5).
      const identifier: FixturePlugin = {
        name: "identifier",
        manifest: { uses: { transcript: true } },
        source: `export default { setup(ctx) {
    ctx.decorateTranscript((entry) => {
      const d = document.createElement("i");
      d.className = "harness-id";
      d.dataset.id = entry.id;
      return d;
    });
  } };`,
      };
      const booted = await boot({ plugins: [identifier] });
      const { page } = booted;
      const shown = () =>
        page.evaluate(() =>
          [...document.getElementsByClassName("message_07S1Yg")].map((row) => ({
            id: (row.getElementsByClassName("harness-id")[0] as HTMLElement | undefined)?.dataset
              .id,
            text: row.textContent ?? "",
          })),
        );
      try {
        await page.waitForFunction(
          () => document.getElementsByClassName("harness-id").length === 2,
        );
        await page.evaluate(() => {
          const w = window as unknown as { __harness: { pushRecord(message: unknown): void } };
          const stream = (event: unknown) =>
            w.__harness.pushRecord({ type: "stream_event", event, parent_tool_use_id: null });
          stream({
            type: "message_start",
            message: { id: "msg_streamed", role: "assistant", usage: { input_tokens: 1 } },
          });
          stream({
            type: "content_block_start",
            index: 0,
            content_block: { type: "text", text: "a later" },
          });
        });
        await page.waitForFunction(() =>
          document.getElementsByClassName("message_07S1Yg")[2]?.textContent?.includes("a later"),
        );
        const sweeps = (await booted.diagnostics()).transcript.sweeps;
        const completing = "20000000-2000-4000-8000-200000000002";
        await page.evaluate((uuid) => {
          const w = window as unknown as {
            __row?: Element;
            __harness: { pushRecord(message: unknown): void };
          };
          w.__row = document.getElementsByClassName("message_07S1Yg")[2];
          w.__harness.pushRecord({
            type: "assistant",
            uuid,
            timestamp: new Date().toISOString(),
            parent_tool_use_id: null,
            message: {
              id: "msg_streamed",
              role: "assistant",
              content: [{ type: "text", text: "a later answer" }],
            },
          });
        }, completing);
        await page.waitForFunction(() =>
          document
            .getElementsByClassName("message_07S1Yg")[2]
            ?.textContent?.includes("a later answer"),
        );
        // The completion's own commit and nothing after it: another render of the row flips
        // React's fiber pair back and hides the stale read. Commits reach the sweep once per frame.
        await page.evaluate(
          () =>
            new Promise<void>((done) =>
              requestAnimationFrame(() => requestAnimationFrame(() => done())),
            ),
        );
        expect((await booted.diagnostics()).transcript.sweeps).toBeGreaterThan(sweeps);

        const reused = await page.evaluate(
          () =>
            (window as unknown as { __row?: Element }).__row ===
            document.getElementsByClassName("message_07S1Yg")[2],
        );
        expect(reused).toBe(true);
        const rows = await shown();
        expect(rows[2]?.text).toContain("a later answer");
        expect(rows[2]?.id).toBe(completing);
        expect(booted.consoleErrors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("keeps the app's renderer when another injects after it", async () => {
      // What a second react-dom does to the hook: a plugin carrying its own React, or Rigline's
      // own shell. Its commits are not the app's re-renders, and its version is not the app's.
      const intruder: FixturePlugin = {
        name: "intruder",
        manifest: { uses: { transcript: true } },
        source: `export default { setup(ctx) {
    const hook = window.__REACT_DEVTOOLS_GLOBAL_HOOK__;
    window.__intruder = hook.inject({ version: "19.1.0", rendererPackageName: "react-dom" });
    ctx.decorateTranscript((entry) => {
      const d = document.createElement("i");
      d.className = "harness-time";
      d.textContent = entry.at === null ? "?" : "t";
      return d;
    });
  } };`,
      };
      const booted = await boot({ plugins: [intruder] });
      try {
        await booted.page.waitForFunction(() => {
          const rows = [...document.getElementsByClassName("message_07S1Yg")];
          return (
            rows.length === 2 &&
            rows.every((row) => row.getElementsByClassName("harness-time").length === 1)
          );
        });

        // Synchronous, so nothing of the app's can commit in between the two reads.
        const commits = await booted.page.evaluate(() => {
          const w = window as unknown as {
            __intruder: unknown;
            __REACT_DEVTOOLS_GLOBAL_HOOK__: { onCommitFiberRoot(id: unknown, root: unknown): void };
            __rigline: { diagnostics: { react: { commits: number } } };
          };
          const before = w.__rigline.diagnostics.react.commits;
          for (let i = 0; i < 50; i++)
            w.__REACT_DEVTOOLS_GLOBAL_HOOK__.onCommitFiberRoot(w.__intruder, {});
          return { before, after: w.__rigline.diagnostics.react.commits };
        });
        expect(commits.after).toBe(commits.before);

        // The shell's own react-dom is the other renderer, and injects once the shell has loaded.
        await booted.page.waitForSelector(".rigline-pill");
        const d = await booted.diagnostics();
        expect(d.react.version).toMatch(/^18\./);
        expect(d.react.foreign).toBe(2);
        expect(d.transcript.timed).toBe(2);
        expect(booted.consoleErrors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("serves one React to every plugin that imports it, and fails one importing anything else", async () => {
      const importer = (name: string): FixturePlugin => ({
        name,
        manifest: { uses: {} },
        source: `import * as React from "react";
import { jsx } from "react/jsx-runtime";
import { createPortal } from "react-dom";
import { useStore } from "@rigline/plugin-api/ui";
export default { setup() {
  (window.__react ??= {})[${JSON.stringify(name)}] = {
    module: React,
    element: React.isValidElement(jsx("i", {})),
    portal: typeof createPortal,
    useStore: typeof useStore,
  };
} };`,
      });
      const stray: FixturePlugin = {
        name: "stray",
        manifest: { uses: {} },
        source: `import pad from "left-pad";
export default { setup() {} };`,
      };
      const booted = await boot({ plugins: [importer("first"), importer("second"), stray] });
      try {
        const seen = await booted.page.evaluate(() => {
          type Seen = {
            module: { version: string };
            element: boolean;
            portal: string;
            useStore: string;
          };
          const r = (window as unknown as { __react?: Record<string, Seen> }).__react ?? {};
          return {
            same: r.first !== undefined && r.first.module === r.second?.module,
            version: r.first?.module.version ?? null,
            element: r.first?.element ?? false,
            portal: r.first?.portal ?? null,
            useStore: r.first?.useStore ?? null,
          };
        });
        expect(seen.same).toBe(true);
        expect(seen.version).toMatch(/^19\./);
        expect(seen.element).toBe(true);
        expect(seen.portal).toBe("function");
        expect(seen.useStore).toBe("function");

        const d = await booted.diagnostics();
        expect(d.plugins.find((p) => p.name === "first")?.status).toBe("loaded");
        expect(d.plugins.find((p) => p.name === "second")?.status).toBe("loaded");
        const failed = d.plugins.find((p) => p.name === "stray");
        expect(failed?.status).toBe("error");
        expect(failed?.reason).toContain("left-pad");
      } finally {
        await booted.close();
      }
    }, 20000);

    it("reads a fiber off an element react-dom 19 rendered, which Rigline's own pill is", async () => {
      // The nearest thing to a React 19 app until Claude Code ships one (D103): the shell's
      // react-dom, rendering into the same page.
      const shell = readFileSync(join(bundledDir(), "runtime", "shell.js"), "utf8");
      expect(shell).not.toContain("findFiberByHostInstance");
      const anchors = harvestReact(shell);
      expect(anchors.version).toMatch(/^19\./);
      expect(anchors.missing).toEqual([]);

      const booted = await boot();
      try {
        await booted.page.waitForSelector(".rigline-pill");
        const popup = await booted.page.evaluate(() => {
          const w = window as unknown as {
            __rigline: { react: { fiberFor(element: Element): unknown } };
          };
          const pill = document.querySelector(".rigline-pill button");
          const fiber = pill
            ? (w.__rigline.react.fiberFor(pill) as { memoizedProps?: Record<string, unknown> })
            : null;
          return fiber?.memoizedProps?.["aria-haspopup"] ?? null;
        });
        expect(popup).toBe("menu");
      } finally {
        await booted.close();
      }
    }, 20000);

    it("opens Rigline's menu from the pill, holding what a store caught from boot", async () => {
      // The app sends rename_tab during its own boot, before any plugin loads, so only a store
      // subscribed in setup has it by the time the menu opens (D88). The store is written out
      // because a fixture is unbundled and cannot import the plugin-api root.
      const contributor: FixturePlugin = {
        name: "contributor",
        manifest: { uses: { menu: true, messages: ["rename_tab"] } },
        source: `import { jsx } from "react/jsx-runtime";
import { useStore } from "@rigline/plugin-api/ui";
export default { setup(ctx) {
  let value = null;
  const listeners = new Set();
  const title = {
    get: () => value,
    set: (next) => { value = next; for (const l of [...listeners]) l(); },
    subscribe: (l) => { listeners.add(l); return () => listeners.delete(l); },
  };
  ctx.onMessage("rename_tab", (payload) => title.set(payload.title));
  ctx.menu(() => jsx("span", { className: "harness-entry", children: useStore(title) ?? "nothing" }));
} };`,
      };
      const booted = await boot({ plugins: [contributor] });
      try {
        await booted.page.waitForSelector(".rigline-pill");
        expect(await booted.page.$(".harness-entry")).toBeNull();

        await booted.page.click(".rigline-pill");
        const entry = await booted.page.waitForSelector(".harness-entry");
        expect(await entry.textContent()).not.toBe("nothing");

        await booted.page.keyboard.press("Escape");
        await booted.page.waitForSelector(".harness-entry", { state: "detached" });
        const d = await booted.diagnostics();
        expect(d.plugins.find((p) => p.name === "contributor")?.status).toBe("loaded");
        expect(booted.consoleErrors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("disables a plugin whose menu component throws, and keeps everybody else's", async () => {
      const entry = (name: string, body: string): FixturePlugin => ({
        name,
        manifest: { uses: { menu: true } },
        source: `import { jsx } from "react/jsx-runtime";
export default { setup(ctx) { ctx.menu(() => { ${body} }); } };`,
      });
      const booted = await boot({
        plugins: [
          entry("thrower", 'throw new Error("no menu for you");'),
          entry("steady", 'return jsx("span", { className: "harness-steady", children: "ok" });'),
        ],
      });
      try {
        await booted.page.waitForSelector(".rigline-pill");
        await booted.page.click(".rigline-pill");
        await booted.page.waitForSelector(".harness-steady");

        const d = await booted.diagnostics();
        const thrower = d.plugins.find((p) => p.name === "thrower");
        expect(thrower?.status).toBe("error");
        expect(thrower?.reason).toContain("no menu for you");
        expect(d.plugins.find((p) => p.name === "steady")?.status).toBe("loaded");
        // The shell itself is unharmed: its own errors would be here.
        expect(d.errors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("shows every contributor's checks under Diagnostics, Rigline's own, and copies the report", async () => {
      // No plugin contributes to the menu: what explains the pill's count is the host's (D119).
      const failing: FixturePlugin = {
        name: "failing",
        manifest: {},
        source: `export default { setup(ctx) {
    ctx.check("always fails", () => ({ verdict: "fail", detail: "on purpose" }));
  } };`,
      };
      const booted = await boot({ plugins: [failing] });
      const { page } = booted;
      try {
        await page.waitForSelector(".rigline-pill-failing");
        const rig = page.locator(".rigline-pill button");
        expect(await rig.getAttribute("title")).toBeNull();
        expect(await rig.getAttribute("aria-label")).toMatch(/^RIG, \d+ failing$/);
        await page.evaluate(() => {
          const w = window as unknown as { __copied?: string };
          document.execCommand = (command: string) => {
            w.__copied = (document.activeElement as HTMLTextAreaElement).value;
            return command === "copy";
          };
        });
        await page.click(".rigline-pill");
        await page.getByRole("menuitem", { name: /^Diagnostics.*failing/ }).click();
        const lines = await page.locator(".rigline-menu pre").textContent();
        expect(lines?.split("\n")[0]).toMatch(/^rigline/);
        expect(lines).toContain("failing  (1 failing)\n  FAIL  always fails — on purpose");

        await page.getByRole("menuitem", { name: /^Copy report/ }).click();
        await page.getByRole("menuitem", { name: /^Copied/ }).waitFor();
        const copied = await page.evaluate(
          () => (window as unknown as { __copied?: string }).__copied,
        );
        expect(copied?.split("\n")[0]).toBe("rigline report");
        expect(copied).toContain(`extension  ${VERSION}, surface editor`);
        expect(copied).toContain("FAIL  always fails — on purpose");
        expect(booted.consoleErrors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("stays plain over what waits on a release, and goes red over a refused plugin the person added (D153)", async () => {
      const refused = (added: boolean): FixturePlugin => ({
        name: "needy",
        added,
        manifest: { uses: { anchors: ["worktreePill"] } },
        source: "export default { setup() {} };",
      });
      const remove = { anchors: ["worktreePill"] };
      const bundled = await boot({ plugins: [refused(false)], remove });
      try {
        const { page } = bundled;
        await page.click(".rigline-pill");
        // Two lines: the anchor, and the bundled plugin refused for want of it.
        const entry = page.getByRole("menuitem", { name: /^Diagnostics.*2 waiting on a release/ });
        await entry.waitFor();
        expect(await page.locator(".rigline-pill").first().textContent()).toBe("RIG");
        expect(await page.locator(".rigline-pill-failing").count()).toBe(0);
        await entry.click();
        const lines = await page.locator(".rigline-menu pre").textContent();
        expect(lines).toContain("WAIT  every plugin loaded — needy refused:");
        expect(lines).toContain("WAIT  anchors: table resolves against this extension");
      } finally {
        await bundled.close();
      }

      const added = await boot({ plugins: [refused(true)], remove });
      try {
        await added.page.waitForSelector(".rigline-pill-failing");
        expect(await added.page.locator(".rigline-pill").first().textContent()).toBe("RIG 1");
      } finally {
        await added.close();
      }
    }, 30000);

    it("moves focus across two plugins' entries, drills in and out, and keeps Escape from the app", async () => {
      const alpha: FixturePlugin = {
        name: "alpha",
        manifest: { uses: { menu: true } },
        source: `import { jsx } from "react/jsx-runtime";
import { MenuItem } from "@rigline/plugin-api/ui";
export default { setup(ctx) {
  ctx.menu(() => jsx(MenuItem, { label: "Alpha one", onSelect: () => { window.__chosen = "alpha"; } }));
} };`,
      };
      const beta: FixturePlugin = {
        name: "beta",
        manifest: { uses: { menu: true } },
        source: `import { jsx, jsxs } from "react/jsx-runtime";
import { MenuItem, Submenu } from "@rigline/plugin-api/ui";
export default { setup(ctx) {
  ctx.menu(() => jsxs(Submenu, { label: "Beta sub", children: [
    jsx(MenuItem, { label: "Inner one" }, "1"),
    jsx(MenuItem, { label: "Inner two" }, "2"),
  ] }));
} };`,
      };
      const booted = await boot({ plugins: [alpha, beta] });
      const { page } = booted;
      const focused = (): Promise<string | null> =>
        page.evaluate(() => {
          const el = document.activeElement;
          return el?.getAttribute("role") === "menu" ? "(menu)" : (el?.textContent ?? null);
        });
      try {
        await page.waitForSelector(".rigline-pill");
        await page.evaluate(() => {
          const w = window as unknown as { __escapes: number };
          w.__escapes = 0;
          document.addEventListener("keydown", (e) => {
            if (e.key === "Escape") w.__escapes += 1;
          });
        });

        await page.focus(".rigline-pill button");
        await page.keyboard.press("Enter");
        await page.waitForSelector(".rigline-menu");
        expect(await focused()).toBe("Alpha one");
        await page.keyboard.press("ArrowDown");
        expect(await focused()).toContain("Beta sub");
        // Rigline's own entries, Diagnostics, Layout and Settings, after every plugin's.
        await page.keyboard.press("ArrowDown");
        expect(await focused()).toContain("Diagnostics");
        await page.keyboard.press("ArrowDown");
        expect(await focused()).toContain("Layout");
        await page.keyboard.press("ArrowDown");
        expect(await focused()).toContain("Settings");
        await page.keyboard.press("ArrowDown");
        expect(await focused()).toBe("Alpha one");
        await page.keyboard.press("ArrowUp");
        expect(await focused()).toContain("Settings");
        await page.keyboard.press("ArrowUp");
        expect(await focused()).toContain("Layout");
        await page.keyboard.press("ArrowUp");
        expect(await focused()).toContain("Diagnostics");
        await page.keyboard.press("ArrowUp");
        expect(await focused()).toContain("Beta sub");

        await page.keyboard.press("ArrowRight");
        expect(await focused()).toBe("Inner one");
        expect(await page.isVisible("text=Alpha one")).toBe(false);
        await page.keyboard.press("End");
        expect(await focused()).toBe("Inner two");
        await page.keyboard.press("ArrowLeft");
        expect(await focused()).toContain("Beta sub");

        await page.keyboard.press("Enter");
        expect(await focused()).toBe("Inner one");
        await page.keyboard.press("Escape");
        expect(await focused()).toContain("Beta sub");
        await page.keyboard.press("Escape");
        await page.waitForSelector(".rigline-menu", { state: "detached" });
        expect(
          await page.evaluate(
            () => document.activeElement === document.querySelector(".rigline-pill button"),
          ),
        ).toBe(true);
        expect(
          await page.evaluate(() => (window as unknown as { __escapes: number }).__escapes),
        ).toBe(0);

        // Opened with the pointer, nothing is highlighted until something moves.
        await page.click(".rigline-pill");
        await page.waitForSelector(".rigline-menu");
        expect(await focused()).toBe("(menu)");
        await page.click("text=Alpha one");
        await page.waitForSelector(".rigline-menu", { state: "detached" });
        expect(
          await page.evaluate(() => (window as unknown as { __chosen?: string }).__chosen),
        ).toBe("alpha");
        expect(booted.consoleErrors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("keeps the menu open when onSelect prevents it, and disables a plugin whose handler throws", async () => {
      const item = (name: string, label: string, body: string): FixturePlugin => ({
        name,
        manifest: { uses: { menu: true } },
        source: `import { jsx } from "react/jsx-runtime";
import { MenuItem } from "@rigline/plugin-api/ui";
export default { setup(ctx) {
  ctx.menu(() => jsx(MenuItem, { label: ${JSON.stringify(label)}, onSelect: (event) => { ${body} } }));
} };`,
      });
      const booted = await boot({
        plugins: [
          item(
            "keeper",
            "Keep",
            "event.preventDefault(); window.__kept = (window.__kept ?? 0) + 1;",
          ),
          item("faulty", "Explode", 'throw new Error("handler boom");'),
        ],
      });
      const { page } = booted;
      try {
        await page.waitForSelector(".rigline-pill");
        await page.click(".rigline-pill");
        await page.click("text=Keep");
        expect(await page.isVisible(".rigline-menu")).toBe(true);
        expect(await page.evaluate(() => (window as unknown as { __kept?: number }).__kept)).toBe(
          1,
        );

        await page.click("text=Explode");
        await page.waitForSelector("text=Explode", { state: "detached" });
        expect(await page.isVisible("text=Keep")).toBe(true);
        const d = await booted.diagnostics();
        const faulty = d.plugins.find((p) => p.name === "faulty");
        expect(faulty?.status).toBe("error");
        expect(faulty?.reason).toContain("handler boom");
        expect(d.plugins.find((p) => p.name === "keeper")?.status).toBe("loaded");
        expect(d.errors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("degrades a plugin over a missing optional and refuses the one that required it", async () => {
      // The acceptance case for D41, at the DOM tier: one identifier gone from the tables the
      // loader reads, two plugins declaring it, and two different verdicts. Nothing about the
      // bundle changes — only what the loader believes about it, which is the state an extension
      // update leaves behind.
      const optimist: FixturePlugin = {
        name: "optimist",
        manifest: {
          uses: {
            anchors: ["modelPill"],
            mount: true,
            optional: {
              ...EMPTY_DECLARATIONS,
              anchors: ["worktreePill"],
              classes: { OOQiHg: ["worktreePill"] },
            },
          },
        },
        source: `export default { setup(ctx) {
    const result = { anchor: undefined, cls: undefined, watched: 0, threw: null };
    try {
      result.anchor = ctx.optional.anchor("worktreePill");
      result.cls = ctx.optional.cls("OOQiHg", "worktreePill");
      ctx.watch("worktreePill", () => { result.watched += 1; });
    } catch (e) {
      result.threw = String(e && e.message ? e.message : e);
    }
    window.__optional = result;
    ctx.watch("modelPill", (el) => ctx.mountAfter(el, () => {
      const s = document.createElement("span");
      s.className = "harness-badge";
      s.textContent = "O";
      return s;
    }));
  } };`,
      };
      const pessimist: FixturePlugin = {
        name: "pessimist",
        manifest: { uses: { anchors: ["worktreePill"] } },
        source: `window.__staleImported = true;
export default { setup() {} };`,
      };
      const booted = await boot({
        plugins: [optimist, pessimist],
        remove: { anchors: ["worktreePill"] },
      });
      try {
        await booted.page.waitForSelector(".harness-badge");
        const result = await booted.page.evaluate(
          () => (window as unknown as FixtureWindow).__optional,
        );
        expect(result?.threw).toBeNull();
        expect(result?.anchor).toBeNull();
        // The same call shape, the other answer: an optional lookup that resolves returns the
        // class, and only the null case is what the compiler makes an author handle.
        expect(result?.cls).toBe("worktreePill_OOQiHg");
        // watch() on an absent optional anchor watches nothing rather than throwing, which is the
        // same answer an undelivered message gives.
        expect(result?.watched).toBe(0);

        const d = await booted.diagnostics();
        const loaded = d.plugins.find((p) => p.name === "optimist");
        expect(loaded?.status).toBe("loaded");
        expect(loaded?.missingOptional).toEqual([
          'anchor "worktreePill" (OOQiHg.worktreePill) is not in this extension',
        ]);

        const refused = d.plugins.find((p) => p.name === "pessimist");
        expect(refused?.status).toBe("refused");
        expect(refused?.reason).toBe(
          'anchor "worktreePill" (OOQiHg.worktreePill) is not in this extension',
        );
        const imported = await booted.page.evaluate(
          () => (window as unknown as FixtureWindow).__staleImported,
        );
        expect(imported).toBeUndefined();
      } finally {
        await booted.close();
      }
    }, 20000);

    it("takes a selector the browser cannot parse as unresolved, and keeps the pill up", async () => {
      // An anchors.json refinement that does not parse: every query with it would throw, which took
      // down the pill, the menu and every later watch, and said nothing.
      const spacer: FixturePlugin = {
        name: "spacer",
        manifest: { uses: { anchors: ["footerSpacer"], mount: true } },
        source: `window.__staleImported = true;
export default { setup() {} };`,
      };
      const booted = await boot({
        plugins: [spacer, mounterPlugin],
        selectors: { footerSpacer: ".footerSpacer]" },
      });
      try {
        await booted.page.waitForSelector(".harness-badge");
        await booted.page.waitForSelector(".rigline-pill-fixed .rigline-pill");

        const d = await booted.diagnostics();
        const refused = d.plugins.find((p) => p.name === "spacer");
        expect(refused?.status).toBe("refused");
        expect(refused?.reason).toMatch(
          /^anchor "footerSpacer" has a selector that does not parse, \.footerSpacer\]: /,
        );
        expect(d.errors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("refuses only the transcript's plugins when react-dom lacks what the host reads rows with", async () => {
      // D102 at the DOM tier: the tables say react-dom has lost something, and a plugin requiring the
      // transcript is refused by that reason while one taking it optionally, and one never asking,
      // both load.
      const needy: FixturePlugin = {
        name: "needy",
        manifest: { uses: { transcript: true } },
        source: `window.__staleImported = true;
export default { setup() {} };`,
      };
      const hopeful: FixturePlugin = {
        name: "hopeful",
        manifest: { uses: { optional: { ...EMPTY_DECLARATIONS, transcript: true } } },
        source: `window.__hopeful = { threw: null };
export default { setup(ctx) {
    try { ctx.decorateTranscript(() => null); }
    catch (e) { window.__hopeful.threw = String(e && e.message || e); }
  } };`,
      };
      const booted = await boot({
        plugins: [needy, hopeful, mounterPlugin],
        remove: { react: ["memoizedProps"] },
      });
      try {
        await booted.page.waitForSelector(".harness-badge");
        const reason =
          `"transcript" needs react-dom's "memoizedProps", which is gone: ` +
          "the host could reach a fiber but not read which message it shows";

        const d = await booted.diagnostics();
        expect(d.plugins.find((p) => p.name === "needy")).toEqual({
          name: "needy",
          status: "refused",
          reason,
        });
        const imported = await booted.page.evaluate(
          () => (window as unknown as FixtureWindow).__staleImported,
        );
        expect(imported).toBeUndefined();

        const hoped = d.plugins.find((p) => p.name === "hopeful");
        expect(hoped?.status).toBe("loaded");
        expect(hoped?.missingOptional).toEqual([reason]);
        const threw = await booted.page.evaluate(
          () => (globalThis as { __hopeful?: { threw: string | null } }).__hopeful?.threw,
        );
        expect(threw).toBeNull();
        expect(d.transcript.sweeps).toBe(0);

        expect(d.plugins).toContainEqual({ name: "mounter", status: "loaded" });
      } finally {
        await booted.close();
      }
    }, 20000);

    it("grants a switch declared only under optional, and re-places a mount without rebuilding it", async () => {
      // Two properties of the capability layer that a plugin can only find out about the hard way.
      // A switch under `uses.optional` is still declared: optional changes the verdict when what it
      // rests on is gone, never whether the method exists. And a mount the host puts back is the
      // node the plugin built, so a reference it kept, and anything it hung on that node, survives.
      const survivor: FixturePlugin = {
        name: "survivor",
        manifest: {
          uses: {
            anchors: ["modelPill"],
            mount: true,
            optional: { ...EMPTY_DECLARATIONS, session: true },
          },
        },
        source: `export default { setup(ctx) {
    const state = { sessions: 0, threw: null, clicks: 0, builds: 0, sameNode: null };
    window.__survivor = state;
    try {
      ctx.onSessionId(() => { state.sessions += 1; });
    } catch (e) {
      state.threw = String(e && e.message ? e.message : e);
    }
    ctx.watch("modelPill", (pill) => ctx.mountAfter(pill, () => {
      state.builds += 1;
      const s = document.createElement("span");
      s.className = "harness-badge";
      s.textContent = "S";
      // A listener on the node itself: it survives a re-placement only if the node does.
      s.addEventListener("click", () => { state.clicks += 1; });
      state.node = s;
      return s;
    }));
    window.__detach = () => {
      const badge = document.getElementsByClassName("harness-badge")[0];
      badge.remove();
      // A re-render is what takes a mount away and what puts it back (D52), so the detach has to be
      // one. Removing the node alone proved nothing once the host stopped watching every mutation
      // in the document: it would have sat there until the app happened to commit for its own
      // reasons, which is a race dressed up as a test.
      window.__harness.rerender();
    };
  } };`,
      };
      const booted = await boot({ plugins: [survivor] });
      try {
        await booted.page.waitForSelector(".harness-badge");
        const before = await booted.page.evaluate(
          () => (window as unknown as SurvivorWindow).__survivor,
        );
        // Declared only under optional, and the handler still fired with the current session.
        expect(before?.threw).toBeNull();
        expect(before?.sessions).toBeGreaterThan(0);
        expect(before?.builds).toBe(1);

        // Detach it in a re-render, and let the shared per-commit pass put it back.
        await booted.page.evaluate(() => (window as unknown as SurvivorWindow).__detach?.());
        await booted.page.waitForSelector(".harness-badge");
        await booted.page.click(".harness-badge");

        const after = await booted.page.evaluate(() => {
          const w = window as unknown as SurvivorWindow;
          return {
            state: w.__survivor,
            isSameNode: document.getElementsByClassName("harness-badge")[0] === w.__survivor?.node,
          };
        });
        // Re-placed, not rebuilt: one build, the same node object, and its listener still attached.
        expect(after.state?.builds).toBe(1);
        expect(after.isSameNode).toBe(true);
        expect(after.state?.clicks).toBe(1);

        const d = await booted.diagnostics();
        expect(d.plugins.find((p) => p.name === "survivor")?.status).toBe("loaded");
        // The instrument D52 is waiting on, asserted against the real bundle: commits are driving
        // this, the re-placement above was counted, and nothing is stuck detached from a live
        // anchor. `replaced` is the number that decides whether replaceLost survives at all.
        expect(d.mounts.driver).toBe("commit");
        expect(d.mounts.replaced).toBeGreaterThan(0);
        expect(d.mounts.lost).toBe(0);
        expect(d.mounts.moved).toBe(0);
        expect(d.mounts.active).toBeGreaterThan(0);
        // The meters and the flight recorder (D53), pinned in a real browser because both are
        // things a Node test cannot reach: a peak is only meaningful against real traffic, and
        // localStorage is exactly the API that is present and then throws on use.
        expect(d.meters.inbound?.peak).toBeGreaterThan(0);
        expect(d.meters.replace?.peak).toBeGreaterThan(0);
        expect(d.storage.available).toBe(true);
        expect(d.storage.writes).toBeGreaterThan(0);
        expect(d.storage.failures).toBe(0);
        expect(d.storage.bytes).toBeGreaterThan(0);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("follows an anchor that a re-render moved rather than replaced", async () => {
      // The symptom that sent us looking (first seen in the prototype, and again
      // in 1.0 on 2026-09-14): an attachment chip reorders the composer footer, the model pill goes
      // to the end of the row, and every decoration anchored to it stays behind. The node is still
      // connected and the pill is still the same element, so neither "put back what was detached"
      // nor "re-anchor when the element changes" sees anything wrong. Only a position check does.
      const booted = await boot({ plugins: [mounterPlugin] });
      try {
        await booted.page.waitForSelector(".harness-badge");
        // Move the pill to the end of its own parent, which is what the app's own re-render does,
        // and then let a real commit drive the pass.
        await booted.page.evaluate(() => {
          const pill = document.getElementsByClassName("modelPill_gGYT1w")[0];
          pill?.parentElement?.appendChild(pill);
          (window as unknown as { __harness?: { rerender: () => void } }).__harness?.rerender();
        });
        await booted.page.waitForFunction(() => {
          const pill = document.getElementsByClassName("modelPill_gGYT1w")[0];
          const badge = document.getElementsByClassName("harness-badge")[0];
          return pill != null && badge != null && pill.nextElementSibling === badge;
        });

        const d = await booted.diagnostics();
        // Counted as a move, not as a re-placement: the node never left the document, and the two
        // numbers answer different questions (D52).
        expect(d.mounts.moved).toBeGreaterThan(0);
        expect(d.mounts.lost).toBe(0);
        expect(booted.consoleErrors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("stays on the model picker when a second control wears the pill's class", async () => {
      // The symptom this whole layer exists for (D7). `modelPill_gGYT1w` is on the model picker
      // *and* on the agent-map button, because both are pills; a watch that resolved the class and
      // took the first match gave three first-party decorations to whichever came first in the
      // document, passing every check while pointing at the wrong control. The decoy below is that
      // button in miniature: same class, first in the footer, and not a combobox.
      const booted = await boot({ plugins: [mounterPlugin] });
      try {
        await booted.page.waitForSelector(".harness-badge");
        await booted.page.evaluate(() => {
          const pill = document.querySelector('.modelPill_gGYT1w[role="combobox"]');
          const decoy = document.createElement("button");
          decoy.className = pill?.className ?? "modelPill_gGYT1w";
          decoy.id = "harness-decoy";
          decoy.textContent = "Agents";
          // Ahead of #root rather than inside the footer, for one reason only: React reconciles
          // away a foreign child of a container it owns, and the decoy has to survive the commits
          // below to be a decoy at all. What matters is that it carries the class and comes first
          // in document order, which is precisely what the old class lookup went by.
          document.body.insertBefore(decoy, document.body.firstChild);
          (window as unknown as { __harness?: { rerender: () => void } }).__harness?.rerender();
        });
        // Several commits, so a watch that was going to re-anchor has had every chance to.
        await booted.page.evaluate(() => {
          const w = window as unknown as { __harness?: { rerender: () => void } };
          for (let i = 0; i < 3; i++) w.__harness?.rerender();
        });
        await booted.page.waitForTimeout(300);

        const info = await booted.page.evaluate(() => {
          const badge = document.getElementsByClassName("harness-badge")[0] ?? null;
          const picker = document.querySelector('.modelPill_gGYT1w[role="combobox"]');
          const byClass = document.getElementsByClassName("modelPill_gGYT1w")[0] ?? null;
          return {
            pills: document.getElementsByClassName("modelPill_gGYT1w").length,
            classFirstIsDecoy: byClass?.id === "harness-decoy",
            onPicker: picker !== null && picker.nextElementSibling === badge,
            badgeInDecoy: document.getElementById("harness-decoy")?.contains(badge) ?? false,
            badges: document.getElementsByClassName("harness-badge").length,
          };
        });
        // The decoy is in the document, shares the class, and is what the class lookup this
        // replaced would have handed over — so the assertion below is about which of the two the
        // anchor resolved to, not about there being only one to resolve to.
        expect(info.pills).toBeGreaterThan(1);
        expect(info.classFirstIsDecoy).toBe(true);
        expect(info.onPicker).toBe(true);
        expect(info.badgeInDecoy).toBe(false);
        expect(info.badges).toBe(1);
        expect(booted.consoleErrors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("says so when an anchor that names one element matches two", async () => {
      // The runtime half of the same question, and the reason both halves exist (D7). The build
      // check counts how many places the bundle applies a class and would say nothing here: the
      // decoy below matches the *refined* selector, which is a refinement that has stopped
      // refining, and only counting elements on screen can catch that.
      const booted = await boot({ plugins: [mounterPlugin] });
      try {
        await booted.page.waitForSelector(".harness-badge");
        await booted.page.evaluate(() => {
          const decoy = document.createElement("button");
          decoy.className = "modelPill_gGYT1w";
          decoy.setAttribute("role", "combobox");
          decoy.id = "harness-twin";
          document.body.appendChild(decoy);
          const w = window as unknown as { __harness?: { rerender: () => void } };
          w.__harness?.rerender();
        });
        // A predicate rather than a sleep, and deliberately not an async one: an async callback
        // here resolves to a promise, which Playwright reads as truthy on the first poll and
        // returns from immediately.
        await booted.page.waitForFunction(() => {
          const w = window as unknown as {
            __rigline?: { diagnostics: { mounts: { multiple: Record<string, number> } } };
          };
          return (w.__rigline?.diagnostics.mounts.multiple.modelPill ?? 0) >= 2;
        });

        const d = await booted.diagnostics();
        expect(d.mounts.multiple.modelPill).toBe(2);
        // A second control wearing the anchor is not a crash and does not disable anything: the
        // panel is fine and the claim is not, which is a warning and a diagnostic, not an error.
        expect(booted.consoleErrors).toEqual([]);
        expect(d.errors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("leaves a correctly placed mount alone, so a commit is not a DOM write", async () => {
      // The other half of the same change, and the risk it introduced. Re-checking position every
      // commit is only safe because `place` is skipped when the node already sits where it belongs;
      // without that the host would rewrite every mount once per frame and drop any selection
      // inside one. Many commits, no moves, is the assertion.
      const booted = await boot({ plugins: [mounterPlugin] });
      try {
        await booted.page.waitForSelector(".harness-badge");
        await booted.page.evaluate(() => {
          const w = window as unknown as { __harness?: { rerender: () => void } };
          for (let i = 0; i < 5; i++) w.__harness?.rerender();
        });
        await booted.page.waitForTimeout(300);

        const d = await booted.diagnostics();
        expect(d.mounts.moved).toBe(0);
        expect(d.mounts.lost).toBe(0);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("mounts before an anchor in registry order, which is what footer decorations need", async () => {
      // `mountBefore` exists because the composer footer measures its own element children and
      // reflows on the total, so a decoration belongs at the end of the footer's left cluster,
      // against the spacer that divides it from the right one (D54). Nothing unconditional sits
      // immediately before that spacer, so `mountAfter` cannot express the position at all.
      //
      // Registry order has to read the same way it does for `mountAfter` — lowest order leftmost —
      // which for a `before` mount means the *highest* order ends up nearest the anchor. Two
      // plugins is the only way to assert that; one node proves nothing about ordering.
      const first: FixturePlugin = {
        name: "first",
        manifest: { uses: { anchors: ["footerSpacer"], mount: true } },
        source: `export default { setup(ctx) {
    ctx.watch("footerSpacer", (el) => ctx.mountBefore(el, () => {
      const s = document.createElement("span");
      s.className = "harness-before";
      s.textContent = "1";
      return s;
    }));
  } };`,
      };
      const second: FixturePlugin = {
        name: "second",
        manifest: { uses: { anchors: ["footerSpacer"], mount: true } },
        source: `export default { setup(ctx) {
    ctx.watch("footerSpacer", (el) => ctx.mountBefore(el, () => {
      const s = document.createElement("span");
      s.className = "harness-before";
      s.textContent = "2";
      return s;
    }));
  } };`,
      };
      const booted = await boot({ plugins: [first, second] });
      try {
        await booted.page.waitForFunction(
          () => document.getElementsByClassName("harness-before").length === 2,
        );
        const placement = await booted.page.evaluate(() => {
          const spacer = document.getElementsByClassName("spacer_gGYT1w")[0] ?? null;
          const order: string[] = [];
          let sibling = spacer?.previousElementSibling ?? null;
          while (sibling?.hasAttribute("data-rigline-mount")) {
            order.unshift(sibling.getAttribute("data-rigline-mount") ?? "?");
            sibling = sibling.previousElementSibling;
          }
          return {
            order,
            // The footer is the container whose children are measured; being *in* it is the
            // point of the placement, not an incidental consequence of it.
            inFooter:
              document
                .getElementsByClassName("harness-before")[0]
                ?.parentElement?.classList.contains("inputFooter_gGYT1w") ?? false,
          };
        });
        expect(placement.order).toEqual(["first", "second"]);
        expect(placement.inFooter).toBe(true);

        const d = await booted.diagnostics();
        expect(d.mounts.abandoned).toEqual([]);
        expect(booted.consoleErrors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 30000);

    it("gives up on a mount that keeps being undone, rather than fighting it every frame", async () => {
      // D54. The host re-places a mount it finds out of position, once per commit; when something
      // else moves it straight back, that is a fight the host loses at frame rate, and the panel
      // flickers for as long as it keeps trying. The real case is subtler than this — a decoration
      // inside a container whose owner measures its children, where the host's own insertion is
      // what re-triggers the measurement — but the host cannot see a cause either way. All it can
      // see is that it keeps acting and the world keeps not staying as it left it, which is what
      // this reproduces directly.
      const stubborn: FixturePlugin = {
        name: "stubborn",
        manifest: { uses: { anchors: ["footerSpacer"], mount: true } },
        source: `export default { setup(ctx) {
    ctx.watch("footerSpacer", (el) => ctx.mountBefore(el, () => {
      const s = document.createElement("span");
      s.className = "harness-stubborn";
      s.textContent = "X";
      return s;
    }));
  } };`,
      };
      const booted = await boot({ plugins: [stubborn] });
      try {
        await booted.page.waitForSelector(".harness-stubborn");
        // The undo has to land before the next pass, not merely before the next commit, which is
        // what makes this an observer rather than a step in the loop below. An earlier version
        // moved the node once per re-render and never tripped the damper, correctly: the host got
        // a clean pass in between every fought one, and a correction that sticks even briefly is
        // not a fight. A MutationObserver fires as a microtask straight after the host's own DOM
        // write, so every pass finds the node displaced, which is the real pathology's shape.
        // Re-parenting is idempotent — a node already in `body` is left alone — so the callback
        // cannot re-queue itself.
        await booted.page.evaluate(() => {
          const undo = () => {
            const node = document.getElementsByClassName("harness-stubborn")[0];
            if (node && node.parentElement !== document.body) document.body.appendChild(node);
          };
          new MutationObserver(undo).observe(document.body, { childList: true, subtree: true });
          undo();
        });
        // Spaced over frames because the pre hook coalesces commit notices to one a frame: a tight
        // loop of re-renders would be a handful of passes rather than the thirty-odd this needs.
        await booted.page.evaluate(async () => {
          const w = window as unknown as { __harness?: { rerender: () => void } };
          const frame = () =>
            new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          for (let i = 0; i < 45; i++) {
            w.__harness?.rerender();
            await frame();
          }
        });

        const d = await booted.diagnostics();
        expect(d.mounts.abandoned).toHaveLength(1);
        expect(d.mounts.abandoned[0]).toContain("stubborn");
        // Not left where it last landed: half of an oscillation has the node somewhere nobody
        // chose, and a ghost on screen is worse than a decoration that is plainly gone.
        const present = await booted.page.evaluate(
          () => document.getElementsByClassName("harness-stubborn").length,
        );
        expect(present).toBe(0);
        // Reported through the plugin's own failure path, so it is the plugin that is disabled and
        // named, not the panel that is degraded anonymously (D27).
        expect(d.plugins.find((p) => p.name === "stubborn")?.status).toBe("error");
        expect(booted.consoleErrors.join("\n")).toContain("stubborn");
      } finally {
        await booted.close();
      }
    }, 40000);

    it("gives up on a watch whose anchor is replaced every time it re-anchors", async () => {
      // The other half of the damper, and the half the reported case actually ran through (D54).
      // Re-anchoring tears one mount down and attaches another rather than repositioning a node, so
      // `moved` and `replaced` both stay flat while the panel flickers at frame rate — which is why
      // the mount counters could not have caught it and why `rebind` exists.
      //
      // The plugin invalidates its own anchor from inside `onFound`, which reads like sabotage and
      // is in fact the pathology's exact shape: in the real case placing the decoration is what
      // makes the app re-render the anchor, so every pass hands the watch a different element and
      // none of it is visible to the host as a cause.
      const churner: FixturePlugin = {
        name: "churner",
        manifest: { uses: { anchors: ["footerSpacer"], mount: true } },
        source: `export default { setup(ctx) {
    ctx.watch("footerSpacer", (el) => {
      const stop = ctx.mountBefore(el, () => {
        const s = document.createElement("span");
        s.className = "harness-churner";
        s.textContent = "C";
        return s;
      });
      el.replaceWith(el.cloneNode(true));
      return stop;
    });
  } };`,
      };
      const booted = await boot({ plugins: [churner] });
      try {
        await booted.page.waitForSelector(".harness-churner");
        await booted.page.evaluate(async () => {
          const w = window as unknown as { __harness?: { rerender: () => void } };
          const frame = () =>
            new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          for (let i = 0; i < 45; i++) {
            w.__harness?.rerender();
            await frame();
          }
        });

        const d = await booted.diagnostics();
        expect(d.mounts.abandoned).toHaveLength(1);
        expect(d.mounts.abandoned[0]).toContain("churner");
        expect(d.mounts.abandoned[0]).toContain("footerSpacer");
        // The number that would have named this from the panel, had it existed at the time.
        expect(d.meters.rebind?.peak ?? 0).toBeGreaterThan(0);
        expect(d.plugins.find((p) => p.name === "churner")?.status).toBe("error");
      } finally {
        await booted.close();
      }
    }, 40000);

    it("joins a tool result back to the call it answers, and drops one it cannot name", async () => {
      // D51. A tool_result block carries a tool_use_id, the output and is_error, and no tool name
      // at all, so the join is the whole value: without it a plugin knows something finished but
      // not what, and acting on the call instead means acting on an intention the user may have
      // declined.
      const watcher: FixturePlugin = {
        name: "watcher",
        manifest: { uses: { tools: true } },
        source: `export default { setup(ctx) {
    const seen = { uses: [], results: [] };
    window.__tools = seen;
    ctx.onToolUse((t) => seen.uses.push(t.name + ":" + t.id));
    ctx.onToolResult((r) => seen.results.push({
      id: r.id, name: r.name, ok: r.ok, input: r.input, content: r.content,
    }));
  } };`,
      };
      const booted = await boot({ plugins: [watcher] });
      try {
        await booted.page.evaluate(() => {
          const push = (window as unknown as ToolsWindow).__harness?.push;
          if (!push) throw new Error("harness push missing");
          const call = (id: string, name: string, input: unknown) => ({
            type: "io_message",
            message: {
              type: "assistant",
              message: { role: "assistant", content: [{ type: "tool_use", id, name, input }] },
            },
          });
          const answer = (id: string, content: unknown, isError?: boolean) => ({
            type: "io_message",
            message: {
              type: "user",
              message: {
                role: "user",
                content: [{ type: "tool_result", tool_use_id: id, content, is_error: isError }],
              },
            },
          });
          push(call("t1", "EnterWorktree", { name: "TD-9" }));
          push(answer("t1", "Entered", false));
          push(call("t2", "EnterWorktree", { name: "TD-10" }));
          push(answer("t2", "The user doesn't want to proceed", true));
          // No call was ever seen for t3: it belongs to a conversation that predates this panel.
          push(answer("t3", "orphan", false));
        });

        const seen = await booted.page.evaluate(() => (window as unknown as ToolsWindow).__tools);
        expect(seen?.uses).toEqual(["EnterWorktree:t1", "EnterWorktree:t2"]);
        expect(seen?.results).toEqual([
          {
            id: "t1",
            name: "EnterWorktree",
            ok: true,
            input: { name: "TD-9" },
            content: "Entered",
          },
          {
            id: "t2",
            name: "EnterWorktree",
            ok: false,
            input: { name: "TD-10" },
            content: "The user doesn't want to proceed",
          },
        ]);

        const d = await booted.diagnostics();
        expect(d.plugins.find((p) => p.name === "watcher")?.status).toBe("loaded");
        expect(booted.consoleErrors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("rewrites an outbound rename_tab once the chain reaches it", async () => {
      // The app renames its own tab reactively once a session exists and the fake host's init
      // reply admits it (page.ts's config.openNewInTab), which races this plugin's own
      // registration: the first rename_tab(s) go out before setup() has run, which the pre hook
      // counts as "missed" rather than applying to them. Once this plugin has seen the app send
      // rename_tab at all, resending it is what makes the rewrite observable without depending
      // on a real user interaction in a headless run — the fallback docs/spikes/playwright-
      // harness.md anticipates for exactly this case.
      const renamerPlugin: FixturePlugin = {
        name: "renamer",
        manifest: {
          uses: { rewrites: { rename_tab: ["title"] }, messages: ["rename_tab"] },
        },
        source: `export default { setup(ctx) {
    let resent = false;
    ctx.rewrite("rename_tab", (m) => ({
      title: "[h] " + (typeof m.title === "string" ? m.title : ""),
    }));
    ctx.onMessage("rename_tab", () => {
      if (resent) return;
      resent = true;
      setTimeout(() => ctx.resend("rename_tab"), 200);
    });
  } };`,
      };
      const booted = await boot({ plugins: [renamerPlugin] });
      try {
        await booted.page.waitForFunction(
          () => {
            const sent =
              (
                window as unknown as {
                  __harness?: { sent: { request?: { type: string; title?: unknown } }[] };
                }
              ).__harness?.sent ?? [];
            return sent.some(
              (m) =>
                m.request?.type === "rename_tab" &&
                typeof m.request.title === "string" &&
                m.request.title.startsWith("[h] "),
            );
          },
          { timeout: 10000 },
        );

        const sent = await booted.sent();
        const renameTabs = sent.filter((m) => m.request?.type === "rename_tab");
        const last = renameTabs.at(-1);
        expect(typeof last?.request?.title).toBe("string");
        expect(last?.request?.title as string).toMatch(/^\[h\] /);

        const d = await booted.diagnostics();
        const record = d.rewrites.find((r) => r.plugin === "renamer" && r.type === "rename_tab");
        expect(record?.applied).toBeGreaterThanOrEqual(1);
      } finally {
        await booted.close();
      }
    }, 20000);

    /**
     * A watch for an anchor this *surface* has not got, which is the same answer to the plugin as an
     * optional anchor this *extension* has not got: nothing to mount on, so watch nothing.
     *
     * `footerSpacer` is measured in the table as editor and sidebar only, and the session list
     * renders no composer. Without this, a plugin that spans all three surfaces reports a decoration
     * missing on the one surface where it was never going to appear — which is exactly what the
     * first live read of the panel showed.
     */
    it("watches nothing for an anchor the table says this surface does not render", async () => {
      const spanningPlugin: FixturePlugin = {
        name: "spanning",
        manifest: { uses: { anchors: ["footerSpacer"], mount: true } },
        source: `window.__spanned = { found: 0 };
export default { setup(ctx) {
    ctx.watch("footerSpacer", () => { window.__spanned.found += 1; });
  } };`,
      };
      const booted = await boot({ plugins: [spanningPlugin], surface: "sessionList" });
      try {
        const state = await booted.page.evaluate(() => {
          const found = (globalThis as { __spanned?: { found: number } }).__spanned?.found ?? -1;
          const bridge = (
            globalThis as {
              __rigline?: {
                checks: {
                  run(): readonly {
                    contributor: string;
                    results: readonly { name: string; verdict: string; detail: string }[];
                  }[];
                } | null;
              };
            }
          ).__rigline;
          const host = bridge?.checks?.run().find((g) => g.contributor === "rigline");
          return {
            found,
            watches: host?.results.find((r) => r.name.startsWith("mount: watches")) ?? null,
          };
        });

        // Registered, never called, and never counted as a watch that found nothing.
        expect(state.found).toBe(0);
        expect(state.watches?.verdict).toBe("n/a");
        expect(state.watches?.detail).toContain("no watches on this surface");

        const d = await booted.diagnostics();
        expect(d.plugins).toContainEqual({ name: "spanning", status: "loaded" });
        expect(booted.consoleErrors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    /**
     * `decorateTranscript` on a surface that renders no rows registers nothing, rather than a
     * decorator that can never fire.
     *
     * Not a tidiness point. The sweep runs on the React commit signal, so a decorator registered on
     * the session list queries for rows once per commit for the life of the window — twenty-seven
     * thousand times in the run that found this — to look for what the anchor table says cannot be
     * there. `transcriptRow` is measured as editor and sidebar, and this reads that rather than
     * naming the surface.
     */
    it("registers no transcript decorator, and so no sweep, where the anchor renders no rows", async () => {
      const decoratorPlugin: FixturePlugin = {
        name: "decorator",
        manifest: { uses: { transcript: true } },
        source: `window.__decorated = { threw: null };
export default { setup(ctx) {
    try { ctx.decorateTranscript(() => null); }
    catch (e) { window.__decorated.threw = String(e && e.message || e); }
  } };`,
      };
      const booted = await boot({ plugins: [decoratorPlugin], surface: "sessionList" });
      try {
        const threw = await booted.page.evaluate(
          () => (globalThis as { __decorated?: { threw: string | null } }).__decorated?.threw,
        );
        // Registered without complaint: a surface with no rows is not a fault, where a missing React
        // renderer is and still throws.
        expect(threw).toBeNull();

        const d = await booted.diagnostics();
        expect(d.transcript.sweeps).toBe(0);
        expect(d.plugins).toContainEqual({ name: "decorator", status: "loaded" });
        expect(booted.consoleErrors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    /**
     * A plugin's own diagnostics, end to end: `ctx.check` with no declaration behind it, grouped
     * under the plugin's name, with the host's above it — and a throwing check rendered as one
     * failing line with the plugin still loaded, which is the decision this whole capability turns
     * on.
     */
    it("groups a plugin's contributed checks under its name, the host's first, and survives one that throws", async () => {
      const checkerPlugin: FixturePlugin = {
        name: "checker",
        // Nothing declared, because a check declares nothing: it names no identifier, so there is
        // no gap a manifest could ever report.
        manifest: { uses: {} },
        source: `export default { setup(ctx) {
    let seen = 0;
    ctx.check("counts something", () => ({ verdict: "pass", detail: seen + " seen" }));
    ctx.check("has had no opportunity", () => ({ verdict: "n/a" }));
    ctx.check("throws", () => { throw new Error("no such element"); });
    ctx.check("answers nonsense", () => ({ verdict: "green" }));
  } };`,
      };
      const booted = await boot({ plugins: [checkerPlugin] });
      try {
        const groups = await booted.page.evaluate(() => {
          const bridge = (
            globalThis as {
              __rigline?: {
                checks: {
                  run(): readonly {
                    contributor: string;
                    failing: number;
                    results: readonly { name: string; verdict: string; detail: string }[];
                  }[];
                } | null;
              };
            }
          ).__rigline;
          return bridge?.checks?.run() ?? null;
        });

        expect(groups).not.toBeNull();
        const names = (groups ?? []).map((g) => g.contributor);
        expect(names[0]).toBe("rigline");
        expect(names).toContain("checker");

        // The host's lines: the kernel's own and every capability module's, keyed by capability.
        const host = (groups ?? []).find((g) => g.contributor === "rigline");
        expect(host?.results.map((r) => r.name)).toEqual(
          expect.arrayContaining(["tables loaded", "mount: re-placement after a re-render"]),
        );
        expect(host?.results.find((r) => r.name === "tables loaded")?.detail).toBe(VERSION);

        const checker = (groups ?? []).find((g) => g.contributor === "checker");
        expect(checker?.results.map((r) => [r.name, r.verdict])).toEqual([
          ["counts something", "pass"],
          ["has had no opportunity", "n/a"],
          ["throws", "fail"],
          ["answers nonsense", "fail"],
        ]);
        expect(checker?.failing).toBe(2);
        expect(checker?.results[2]?.detail).toContain("no such element");
        expect(checker?.results[3]?.detail).toContain("not a verdict");

        // The point of the decision: neither the throw nor the nonsense disabled the plugin, and
        // neither reached diagnostics.errors, where it would have been counted a second time.
        const d = await booted.diagnostics();
        expect(d.plugins).toContainEqual({ name: "checker", status: "loaded" });
        expect(d.errors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("tells a person's click from a plugin's by isTrusted, where userActivation cannot (D120)", async () => {
      // The platform fact uses.modelChoice rests on: a write a person asked for can be told from
      // one a plugin decided on, without trusting the author to know the difference. Both halves
      // are asserted, because the one that reads as obvious is the one that was wrong — see the
      // userActivation expectations at the end.
      const gesture: FixturePlugin = {
        name: "gesture",
        manifest: { uses: { anchors: ["modelPill"], mount: true } },
        source: `export default { setup(ctx) {
    const activation = () => {
      const ua = navigator.userActivation;
      return ua ? ua.isActive : null;
    };
    window.__gestureThrew = null;
    try {
    // Where isTrusted actually lives decides how the host must read it, so find out rather than
    // assume: walk the chain from the instance and describe what owns it.
    const describe = (e) => {
      let o = e;
      while (o !== null) {
        const d = Object.getOwnPropertyDescriptor(o, "isTrusted");
        if (d) {
          return {
            owner: o === e ? "instance" : (o.constructor && o.constructor.name) || "proto",
            kind: d.get ? "getter" : "value",
            value: d.get ? null : d.value,
            configurable: d.configurable,
            writable: d.writable === undefined ? null : d.writable,
          };
        }
        o = Object.getPrototypeOf(o);
      }
      return null;
    };
    const reallyTrusted = (e) => e.isTrusted === true;
    window.__gesture = {
      supported: !!navigator.userActivation,
      activationAtSetup: activation(),
      activationInTimer: null,
      trustedFromClick: null,
      trustedFromScript: null,
      phaseInHandler: null,
      phaseAfterDispatch: null,
      forgedReadsTrue: null,
      forgeThrew: null,
      forgedDesc: null,
      realDesc: null,
    };
    setTimeout(() => { window.__gesture.activationInTimer = activation(); }, 0);

    // A plugin's best effort at a trusted-looking event of its own.
    const forged = new MouseEvent("click");
    window.__gesture.forgedDesc = describe(forged);
    try {
      Object.defineProperty(forged, "isTrusted", { value: true, configurable: true });
      window.__gesture.forgeThrew = false;
    } catch (e) {
      window.__gesture.forgeThrew = true;
    }
    window.__gesture.forgedReadsTrue = forged.isTrusted === true;

    ctx.watch("modelPill", (el) => ctx.mountAfter(el, () => {
      const b = document.createElement("button");
      b.className = "harness-gesture";
      b.textContent = "G";
      b.addEventListener("click", (e) => {
        if (reallyTrusted(e)) {
          window.__gesture.trustedFromClick = true;
          window.__gesture.realDesc = describe(e);
          window.__gesture.phaseInHandler = e.eventPhase;
          // Held past its dispatch, which is what a write after an await would be working from.
          setTimeout(() => { window.__gesture.phaseAfterDispatch = e.eventPhase; }, 0);
        } else {
          window.__gesture.trustedFromScript = false;
        }
      });
      // A plugin firing its own control, which is the case the rule has to exclude.
      setTimeout(() => b.click(), 0);
      return b;
    }));
    } catch (err) { window.__gestureThrew = String(err && err.message || err); }
  } };`,
      };
      const booted = await boot({ plugins: [gesture] });
      try {
        const threw = await booted.page.evaluate(
          () => (window as unknown as { __gestureThrew?: string | null }).__gestureThrew,
        );
        expect(threw).toBeNull();
        await booted.page.waitForSelector(".harness-gesture");
        // Read before clicking: activation is *transient*, so a read taken afterwards cannot tell
        // "the timer had none" from "the click's had not expired yet".
        const before = await booted.page.evaluate(
          () => (window as unknown as GestureWindow).__gesture,
        );
        await booted.page.click(".harness-gesture");
        // The handler holds the event into a timer, so wait for that rather than racing it.
        await booted.page.waitForFunction(
          () => (window as unknown as GestureWindow).__gesture?.phaseAfterDispatch !== null,
        );
        const g = await booted.page.evaluate(() => (window as unknown as GestureWindow).__gesture);

        // `isTrusted` is the discriminator that works, in both directions: the plugin's own
        // `b.click()` is untrusted, a person's click is trusted.
        expect(g?.trustedFromScript).toBe(false);
        expect(g?.trustedFromClick).toBe(true);

        // Why a plain `event.isTrusted === true` is enough, and no prototype-getter trick is
        // wanted: Blink puts `isTrusted` on the *instance* as a non-configurable accessor, so a
        // plugin cannot shadow it. `defineProperty` throws, and the value still reads false.
        expect(g?.realDesc).toEqual({
          owner: "instance",
          kind: "getter",
          value: null,
          configurable: false,
          writable: null,
        });
        expect(g?.forgedDesc).toEqual(g?.realDesc);
        expect(g?.forgeThrew).toBe(true);
        expect(g?.forgedReadsTrue).toBe(false);

        // And the dispatch has to still be running, so a write cannot work from an event held
        // past its handler: NONE is 0.
        expect(g?.phaseInHandler).not.toBe(0);
        expect(g?.phaseAfterDispatch).toBe(0);

        // `navigator.userActivation` exists but is **not** usable here, and this records why so
        // nobody reaches for it again: it reads active at setup and inside a timer, before any
        // click in the page at all, so it cannot tell a person's write from a plugin's.
        expect(g?.supported).toBe(true);
        expect(before?.activationAtSetup).toBe(true);
        expect(before?.activationInTimer).toBe(true);

        const d = await booted.diagnostics();
        expect(d.plugins).toContainEqual({ name: "gesture", status: "loaded" });
      } finally {
        await booted.close();
      }
    }, 20000);

    it("hands each plugin its own settings, frozen, and {} to one with none (D138)", async () => {
      const reader: FixturePlugin = {
        name: "reader",
        manifest: { uses: { anchors: ["modelPill"], mount: true } },
        source: `export default { setup(ctx) {
    let threw = null;
    try {
      ctx.settings.favourites.push("sneaked");
    } catch (e) {
      threw = String(e && e.message);
    }
    window.__settings = {
      own: ctx.settings,
      frozen: Object.isFrozen(ctx.settings),
      deeplyFrozen: Object.isFrozen(ctx.settings.favourites),
      threw,
    };
    ctx.watch("modelPill", (el) => ctx.mountAfter(el, () => {
      const s = document.createElement("span");
      s.className = "harness-badge";
      s.textContent = "S";
      return s;
    }));
  } };`,
      };
      const bystander: FixturePlugin = {
        name: "bystander",
        manifest: { uses: {} },
        source: `export default { setup(ctx) {
    window.__bystander = { settings: ctx.settings, frozen: Object.isFrozen(ctx.settings) };
  } };`,
      };
      const booted = await boot({
        plugins: [reader, bystander],
        settings: {
          reader: { favourites: ["opus"], somethingNewer: 3 },
          absent: { kept: true },
        },
      });
      try {
        await booted.page.waitForSelector(".harness-badge");
        const read = await booted.page.evaluate(
          () => (window as unknown as SettingsWindow).__settings,
        );
        expect(read?.own).toEqual({ favourites: ["opus"], somethingNewer: 3 });
        expect(read?.frozen).toBe(true);
        // Deep, for the reason a tap's view is deep: a shallow freeze leaves the arrays writable,
        // which is the whole of what the guarantee was about.
        expect(read?.deeplyFrozen).toBe(true);
        expect(read?.threw).toMatch(/read only|not extensible|frozen/i);

        // A plugin with no section gets {}, never another plugin's, and never the whole mapping.
        const other = await booted.page.evaluate(
          () => (window as unknown as SettingsWindow).__bystander,
        );
        expect(other?.settings).toEqual({});
        expect(other?.frozen).toBe(true);

        const d = await booted.diagnostics();
        expect(d.plugins).toContainEqual({ name: "reader", status: "loaded" });
        expect(d.plugins).toContainEqual({ name: "bystander", status: "loaded" });
        expect(d.errors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);
    it("reads the model state off the panel's own session, as its picker draws it (D120)", async () => {
      const watcher: FixturePlugin = {
        name: "watcher",
        manifest: { uses: { models: true } },
        source: `export default { setup(ctx) {
    window.__models = { calls: 0, models: [], unavailable: [], current: null, setting: null, effort: null };
    ctx.onModelState((state) => {
      window.__models = {
        calls: window.__models.calls + 1,
        models: state.models.map((m) => ({ value: m.value, supportsEffort: m.supportsEffort })),
        unavailable: state.unavailable,
        current: state.current ? state.current.value : null,
        setting: state.setting,
        effort: state.effort,
      };
    });
  } };`,
      };
      const booted = await boot({
        plugins: [watcher],
        appModels: { list: KERNEL_MODELS, setting: "opus", effort: "high" },
      });
      const read = () => booted.page.evaluate(() => (window as unknown as ModelsWindow).__models);
      const push = (message: unknown) =>
        booted.page.evaluate((m) => {
          const harness = (window as unknown as ModelsWindow).__harness;
          if (!harness) throw new Error("harness missing");
          harness.push(m);
        }, message);
      const pill = () =>
        booted.page.evaluate(
          () => document.querySelector('.modelPill_gGYT1w[role="combobox"]')?.textContent ?? "",
        );
      try {
        // What the panel launched on, read off its session once the footer is there.
        await vi.waitFor(async () => {
          expect((await read())?.current).toBe("opus");
        });
        expect((await read())?.effort).toBe("high");
        expect((await read())?.models).toHaveLength(2);
        expect(await pill()).toMatch(/^Opus 5\.5/);

        // The host's state naming another model is the user setting, which seeds a session only
        // when it launches: the panel's picker stays where it is, and so does what is live.
        await push({
          type: "request",
          channelId: "",
          requestId: "state-elsewhere",
          request: {
            type: "update_state",
            state: {
              authStatus: {},
              experimentGates: {},
              openNewInTab: true,
              modelSetting: "haiku",
              settings: { effortLevel: "medium" },
            },
          },
        });
        await booted.page.waitForTimeout(200);
        expect((await read())?.current).toBe("opus");
        expect((await read())?.effort).toBe("high");
        expect(await pill()).toMatch(/^Opus 5\.5/);

        // A config replacing the list is followed, and a model it no longer offers is not live.
        await push({
          type: "request",
          channelId: "",
          requestId: "state-replaced",
          request: {
            type: "update_state",
            state: { authStatus: {}, experimentGates: {}, openNewInTab: true },
            config: { models: [{ value: "haiku", resolvedModel: "claude-haiku-5-5" }] },
          },
        });
        await vi.waitFor(async () => {
          expect((await read())?.models).toHaveLength(1);
        });
        expect((await read())?.setting).toBe("opus");
        expect((await read())?.current).toBeNull();

        const d = await booted.diagnostics();
        expect(d.plugins).toContainEqual({ name: "watcher", status: "loaded" });
        expect(d.errors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("applies a choice only on an event a person caused (D120)", async () => {
      const chooser: FixturePlugin = {
        name: "chooser",
        manifest: {
          uses: { models: true, modelChoice: true },
          elements: { go: { title: "Go", placements: ["rigRow"], default: "rigRow" } },
        },
        source: `import { jsx } from "react/jsx-runtime";
export default { setup(ctx) {
    const activation = navigator.userActivation;
    window.__choice = {
      activeAtSetup: activation ? activation.isActive : null,
      forgeThrew: false,
      forgedReads: null,
      synthetic: null,
      clicked: null,
    };
    ctx.element("go", () => jsx("button", {
      type: "button",
      className: "harness-choice",
      onClick: async (event) => {
        const forged = event.nativeEvent ?? event;
        try {
          Object.defineProperty(forged, "isTrusted", { value: true });
        } catch {
          window.__choice = { ...window.__choice, forgeThrew: true };
        }
        window.__choice = { ...window.__choice, forgedReads: forged.isTrusted };
        const made = await ctx.applyChoice({ model: "opus" }, new MouseEvent("click"));
        window.__choice = { ...window.__choice, synthetic: JSON.stringify(made) };
        const real = await ctx.applyChoice({ model: "opus", effort: "high" }, forged);
        window.__choice = { ...window.__choice, clicked: JSON.stringify(real) };
      },
      children: "go",
    }));
  } };`,
      };
      const booted = await boot({
        plugins: [chooser],
        appModels: { list: KERNEL_MODELS, setting: "haiku", effort: null },
      });
      const read = () => booted.page.evaluate(() => (window as unknown as ChoiceWindow).__choice);
      try {
        await booted.page.waitForSelector("button.harness-choice");

        // `navigator.userActivation` is useless as a gesture check: it already reads active in
        // `setup`, before anything has been clicked.
        expect((await read())?.activeAtSetup).toBe(true);

        // A real click from the browser, which is the only kind that counts.
        await booted.page.click("button.harness-choice");
        await vi.waitFor(async () => {
          expect((await read())?.clicked).not.toBeNull();
        });
        const state = await read();

        // `isTrusted` cannot be forged: Blink defines it on the instance as a non-configurable
        // accessor, so the write throws and the value still reads true only because this *is* a
        // real click. The throw is the fact worth pinning.
        expect(state?.forgeThrew).toBe(true);

        // A synthetic event is refused, whatever it carries.
        expect(JSON.parse(state?.synthetic ?? "{}")).toEqual({
          refused: expect.stringContaining("needs the event from something a person did"),
        });

        // The real one applies through the panel's own setters, and resolves with what its
        // controls hold rather than with void; Claude Code's own pill says the same.
        expect(JSON.parse(state?.clicked ?? "{}")).toEqual({
          applied: { model: "opus", effort: "high", thinkingLevel: null, ultracode: null },
        });
        expect(
          await booted.page.evaluate(
            () => document.querySelector('.modelPill_gGYT1w[role="combobox"]')?.textContent,
          ),
        ).toMatch(/^Opus 5\.5.*High/);

        const d = await booted.diagnostics();
        expect(d.plugins).toContainEqual({ name: "chooser", status: "loaded" });
        expect(d.errors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);

    it("renders a settings save as a real link, and refuses another plugin's section (D138)", async () => {
      const saver: FixturePlugin = {
        name: "saver",
        manifest: {
          elements: {
            star: { title: "Star", placements: ["rigRow"], default: "rigRow" },
            thief: { title: "Thief", placements: ["rigRow"], default: "rigRow" },
          },
        },
        source: `import { jsx } from "react/jsx-runtime";
import { SaveSettings } from "@rigline/plugin-api/ui";
export default { setup(ctx) {
    ctx.element("star", () => jsx(SaveSettings, {
      value: { favourites: ["opus"] },
      title: "Star it",
      children: jsx("span", { className: "harness-star", children: "*" }),
    }));
    ctx.element("thief", () => jsx(SaveSettings, {
      value: { stolen: true },
      section: "bystander",
      children: jsx("span", { className: "harness-thief", children: "T" }),
    }));
  } };`,
      };
      const booted = await boot({
        plugins: [saver],
        save: { token: "f".repeat(32), scheme: "vscode" },
        settings: { saver: { favourites: [] } },
      });
      try {
        await booted.page.waitForSelector(".harness-star");

        // The save is an anchor, because only a click that reaches VS Code's own listener saves;
        // the href carries this plugin's section alone, stamped without the plugin naming it.
        const href = await booted.page.getAttribute("a.rigline-ui-save:has(.harness-star)", "href");
        expect(href).toMatch(/^vscode:\/\/rigline\.rigline\/settings\?p=/);
        const sections = await booted.page.evaluate((link) => {
          const encoded = new URL(link).searchParams.get("p") ?? "";
          const json = atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
          return JSON.parse(json).sections;
        }, href ?? "");
        expect(sections).toEqual({
          saver: { from: { favourites: [] }, to: { favourites: ["opus"] } },
        });

        // Another plugin's section is no link at all, with the reason where a person can read it.
        const thief = await booted.page.$("a.rigline-ui-save:has(.harness-thief)");
        expect(thief).toBeNull();
        expect(
          await booted.page.getAttribute("span.rigline-ui-save:has(.harness-thief)", "title"),
        ).toBe("saver may not save bystander's settings");

        const d = await booted.diagnostics();
        expect(d.plugins).toContainEqual({ name: "saver", status: "loaded" });
        expect(d.errors).toEqual([]);
      } finally {
        await booted.close();
      }
    }, 20000);
  },
);
