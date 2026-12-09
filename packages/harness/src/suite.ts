/**
 * The scaffolding every harness test file shares: one browser for the file, a fresh payload and a
 * fresh page per test, and the diagnostics shape a test reads back out of the booted page.
 *
 * Extracted from `test/kernel.test.ts` when the first-party plugins arrived, so each plugin's DOM
 * tests are their own file rather than another block in a growing one. The boot itself is
 * per-test on purpose (docs/spikes/playwright-harness.md): a plugin deliberately made to fail
 * writes an expected `console.error`, and sharing a page would leak it into an unrelated test's
 * assertions.
 *
 * `register` calls vitest's own `beforeAll`/`afterAll`, so it must be called from inside a
 * `describe`. That is the one piece of test-framework knowledge in `src/`, and it is here rather
 * than copied into each test file because the alternative is every file launching its own browser.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  BakedPreset,
  EditorSettings,
  Layout,
  ModelSettings,
  SaveRecord,
} from "@rigline/plugin-api/internal";
import {
  type Browser,
  type BrowserContext,
  type ConsoleMessage,
  chromium,
  type Locator,
  type Page,
} from "playwright";
import { afterAll, beforeAll, onTestFailed } from "vitest";
import { CORPUS_VERSIONS, missing, versionDir } from "../../core/test/corpus.ts";
import { type FixturePlugin, preparePayload, type RemovedIdentifiers } from "./payload.ts";
import type { AppModels, AppSession, Look } from "./page.ts";
import { type Harness, startHarness } from "./server.ts";

export type { FixturePlugin, RemovedIdentifiers } from "./payload.ts";

export interface PluginStatus {
  readonly name: string;
  readonly status: "loaded" | "refused" | "error" | "inactive";
  readonly reason?: string;
  readonly missingOptional?: readonly string[];
}

export interface RewriteRecord {
  readonly plugin: string;
  readonly type: string;
  readonly applied: number;
  readonly ran: number;
  readonly missed: number;
}

/** The fields of `__rigline.diagnostics` the harness tests read. See host/src/kernel/bridge.ts. */
export interface HarnessDiagnostics {
  readonly acquireWrapped: boolean;
  readonly acquireCalled: boolean;
  readonly outboundCount: number;
  readonly inboundCount: number;
  readonly bufferSealed: boolean;
  readonly asked: number;
  readonly identifiersFor: string | null;
  readonly errors: readonly string[];
  readonly react: {
    readonly hook: string;
    readonly version: string | null;
    readonly foreign: number;
  };
  readonly plugins: readonly PluginStatus[];
  readonly rewrites: readonly RewriteRecord[];
  readonly transcript: {
    readonly rows: number;
    readonly entries: number;
    readonly timed: number;
    readonly sweeps: number;
    readonly rebuilds: number;
  };
  readonly mounts: {
    readonly driver: "commit" | "observer";
    readonly active: number;
    readonly replaced: number;
    readonly moved: number;
    readonly lost: number;
    readonly multiple: Readonly<Record<string, number>>;
    readonly abandoned: readonly string[];
  };
  readonly meters: Record<
    string,
    { readonly peak: number; readonly peakAt: number | null; readonly recent: number }
  >;
  readonly storage: {
    readonly available: boolean;
    readonly writes: number;
    readonly failures: number;
    readonly bytes: number;
  };
  readonly broadcast: {
    readonly open: boolean;
    readonly posted: number;
    readonly heard: number;
    readonly dropped: number;
    readonly lastDrop: string | null;
  };
}

/** One message as the fake host recorded it arriving: the envelope, with the inner request. */
export interface OutboundEnvelope {
  readonly type: string;
  readonly request?: { readonly type: string; readonly title?: unknown };
}

/** One panel the harness opened. */
export interface Panel {
  readonly page: Page;
  /** Everything the page logged at error level, plus any uncaught page error. */
  readonly consoleErrors: readonly string[];
  diagnostics(): Promise<HarnessDiagnostics>;
  /** Every message the app sent the fake host, in order. */
  sent(): Promise<readonly OutboundEnvelope[]>;
}

export interface Booted extends Panel {
  /** What the page loads Rigline from, so a test can rewrite a file under it mid-run. */
  readonly payloadDir: string;
  readonly bootMs: number;
  /**
   * How long after the app's own first render the kernel finished loading plugins. The window a
   * test racing the payload falls into, printed rather than assumed: it is small on an idle
   * machine and widens under a full suite, which is why the race only ever showed up there.
   */
  readonly kernelMs: number;
  /**
   * A second panel on the same payload, origin and browser context, as a second editor tab is: what
   * a `BroadcastChannel` needs to reach it (D141).
   */
  another(): Promise<Panel>;
  close(): Promise<void>;
}

export interface BootOptions {
  readonly plugins?: readonly FixturePlugin[];
  readonly surface?: "editor" | "sidebar" | "sessionList";
  /** Identifiers to delete from the tables the loader reads, to stand up an extension update. */
  readonly remove?: RemovedIdentifiers;
  readonly layout?: Layout;
  readonly save?: SaveRecord | null;
  /** The presets the editor lists, as `install` would bake them (D133). */
  readonly presets?: readonly BakedPreset[];
  readonly presetsOmitted?: number;
  /** Per-plugin settings by plugin name, as `install` would bake them (D138). */
  readonly settings?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  /** Rigline's own model settings, as `install` would bake them (D139). */
  readonly model?: ModelSettings;
  /** Rigline's own editor settings, as `install` would bake them (D150). Absent is `ask`. */
  readonly editor?: EditorSettings;
  /** The channel the panels tell each other about a save on, as `install` would bake it (D141). */
  readonly broadcast?: string;
  /** Selectors written over the resolved ones, as a refinement in `anchors.json` would be. */
  readonly selectors?: Readonly<Record<string, string>>;
  /** Where the page's clock starts, installed before it loads, for a test that moves time. */
  readonly clock?: Date;
  /**
   * Whether the fake host says the app should stamp its own messages. On by default, because the
   * extension host's own default is on, so that is the panel a plugin meets (D135).
   */
  readonly appTimestamps?: boolean;
  /**
   * The CLI's `timeFormat`, which the app's own stamp follows and a plugin may follow with it
   * (D135). Absent leaves `claudeSettings` out of the state altogether, which is the ordinary case.
   */
  readonly appTimeFormat?: string;
  /**
   * The models Claude Code offers and the model and effort the panel launches on, so it seeds its
   * session as it does live. Absent, it offers none.
   */
  readonly appModels?: AppModels;
  /** A session saved on disk, which the fake host lists and loads when `activate_session` opens it. */
  readonly appSession?: AppSession;
  /** The window's look. Absent, the run's: `RIGLINE_HARNESS_LOOK`, or the old look. */
  readonly look?: Look;
}

/** The run's look, which is how a vitest project runs the whole tier in one look or the other. */
export function runLook(): Look {
  const value = process.env.RIGLINE_HARNESS_LOOK ?? "old";
  if (value !== "old" && value !== "new") {
    throw new Error(`RIGLINE_HARNESS_LOOK is "${value}", where "old" or "new" was expected`);
  }
  return value;
}

/** An element's tooltip, wherever the look keeps it: the new look's own tip holds it in `data-tip`. */
export async function tipOf(element: Locator): Promise<string | null> {
  return element.evaluate(
    (e) => (e as HTMLElement).title || (e as HTMLElement).dataset.tip || null,
  );
}

/**
 * How many times the composer footer's fit changes over `ms`: its stage, and in the new look its
 * squeeze and what it has lowered. Zero is a footer that has settled rather than one passing through.
 */
export function footerChanges(page: Page, ms = 500): Promise<number> {
  return page.evaluate(
    (ms) =>
      new Promise<number>((resolve) => {
        let count = 0;
        const footer = document.querySelector(".inputFooter_gGYT1w") as Element;
        const observer = new MutationObserver((records) => {
          count += records.length;
        });
        observer.observe(footer, {
          attributes: true,
          attributeFilter: ["data-fit-stage", "data-squeeze", "data-lowered"],
        });
        setTimeout(() => {
          observer.disconnect();
          resolve(count);
        }, ms);
      }),
    ms,
  );
}

interface HarnessWindow {
  readonly __rigline?: { readonly diagnostics: HarnessDiagnostics };
  readonly __harness?: { readonly sent: readonly OutboundEnvelope[] };
}

/** Try launching Chromium once; the failure reason, or null when it launched fine. */
async function chromiumLaunchFailure(): Promise<string | null> {
  try {
    const probe = await chromium.launch();
    await probe.close();
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/**
 * The corpus version every harness file drives: the newest in the record, which `pnpm corpus:add`
 * moves together with `generated.ts` (D148).
 */
export const HARNESS_VERSION = CORPUS_VERSIONS.at(-1) ?? "";

/**
 * Rigline's own elements switched off, for a case about what `rigRow` or the footer holds, or
 * whether a row is there.
 */
export const RIGLINE_OFF: Layout = { off: ["rigline/edit", "rigline/reload", "rigline/editor"] };

/**
 * Why this file's tests cannot run, or null. Read at module scope so a `describe.skipIf` can use
 * it: a fresh clone without the corpus or without a launchable Chromium is not a failure, and a
 * skip with a reason says which of the two it is.
 */
export async function harnessSkipReason(version: string): Promise<string | null> {
  const corpus = missing(version);
  if (corpus) return corpus;
  return await chromiumLaunchFailure();
}

/** Longer than the 30s after which Playwright kills a browser that has not exited. */
const CLOSE_MS = 45_000;

/** What a panel holds that says why a wait on it failed. */
async function describePanel(panel: Panel): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const silent = new Promise<string>((resolve) => {
    timer = setTimeout(() => resolve("the page did not answer within 2s"), 2000);
  });
  const lines = (value: object): string =>
    Object.entries(value)
      .map(([key, held]) => `\n  ${key}: ${JSON.stringify(held)}`)
      .join("");
  const state = await Promise.race([
    panel.diagnostics().then((d) => lines(d ?? { kernel: "none" }), String),
    silent,
  ]);
  clearTimeout(timer);
  return `[harness] ${panel.page.url()}\nconsole errors: ${lines(panel.consoleErrors)}\ndiagnostics: ${state}`;
}

/**
 * Opens the fixture page at `url` in `context` and waits until the kernel has loaded every plugin.
 * The panel is handed to `opened` first, so one that never gets there can still be described.
 */
async function openPanel(
  context: BrowserContext,
  url: string,
  options: BootOptions,
  opened: (panel: Panel) => void,
): Promise<{ readonly panel: Panel; readonly bootMs: number; readonly kernelMs: number }> {
  const page = await context.newPage();
  // Inside every test's own timeout, so a wait that hangs fails naming what it waited for.
  page.setDefaultTimeout(10000);
  const consoleErrors: string[] = [];
  page.on("console", (msg: ConsoleMessage) => {
    if (msg.type() !== "error") return;
    const { url } = msg.location();
    consoleErrors.push(url === "" ? msg.text() : `${msg.text()} (${url})`);
  });
  page.on("pageerror", (err) => {
    const frame = err.stack?.split("\n").find((line) => line.trim().startsWith("at "));
    consoleErrors.push(
      `pageerror: ${err.message}${frame === undefined ? "" : ` (${frame.trim()})`}`,
    );
  });

  const panel: Panel = {
    page,
    consoleErrors,
    diagnostics: () =>
      page.evaluate(
        () => (window as unknown as HarnessWindow).__rigline?.diagnostics as HarnessDiagnostics,
      ),
    sent: () => page.evaluate(() => (window as unknown as HarnessWindow).__harness?.sent ?? []),
  };
  opened(panel);

  if (options.clock) await page.clock.install({ time: options.clock });
  const started = performance.now();
  await page.goto(url);
  // The model pill is the app's own markup, so waiting for it is waiting for a real render
  // rather than for anything Rigline placed. The session list has no composer, so it waits on
  // its own root instead.
  await page.waitForSelector(
    options.surface === "sessionList" ? "#root > *" : ".modelPill_gGYT1w",
    { timeout: 15000 },
  );
  const bootMs = performance.now() - started;
  // And then for the kernel, which is a separate event: the pre hook is static but post.js loads
  // dynamically, so the app's own markup can be on screen before a single plugin's setup() has
  // run. A test that waits on a node its plugin placed gets this for free; one that reads what
  // setup() installed on `window`, or pushes a message expecting a tap to be listening, does not
  // — and it fails only when the machine is loaded enough to widen the window, which is the whole
  // suite and never the test on its own. `bufferSealed` is the signal because post.js sets it in
  // the `finally` of the plugin-loading loop, so it means "every plugin has had its chance",
  // including the ones that were refused.
  await page.waitForFunction(
    () => (window as unknown as HarnessWindow).__rigline?.diagnostics?.bufferSealed === true,
    undefined,
    { timeout: 15000 },
  );
  const kernelMs = performance.now() - started - bootMs;

  return { panel, bootMs, kernelMs };
}

/** One browser for the file, and a `boot` that gives each test its own payload, server and page. */
export function register(version: string): (options?: BootOptions) => Promise<Booted> {
  let browser: Browser;

  beforeAll(async () => {
    browser = await chromium.launch();
  });

  afterAll(async () => {
    await browser?.close();
  }, CLOSE_MS);

  return async function boot(options: BootOptions = {}): Promise<Booted> {
    const dir = mkdtempSync(join(tmpdir(), "rigline-harness-"));
    preparePayload(dir, {
      version,
      plugins: options.plugins ?? [],
      remove: options.remove,
      layout: options.layout,
      save: options.save,
      presets: options.presets,
      presetsOmitted: options.presetsOmitted,
      settings: options.settings,
      model: options.model,
      editor: options.editor,
      broadcast: options.broadcast,
      selectors: options.selectors,
    });
    const harness: Harness = await startHarness({
      bundleDir: join(versionDir(version), "webview"),
      payloadDir: dir,
      surface: options.surface ?? "editor",
      appTimestamps: options.appTimestamps,
      appTimeFormat: options.appTimeFormat,
      appModels: options.appModels,
      appSession: options.appSession,
      look: options.look ?? runLook(),
    });
    const context = await browser.newContext();

    const panels: Panel[] = [];
    const opened = (panel: Panel): void => void panels.push(panel);
    const describeAll = async (): Promise<string> =>
      (await Promise.all(panels.map(describePanel))).join("\n");
    // Read before the page goes, and printed only once the test is known to have failed.
    let report: string | null = null;
    onTestFailed(async () => console.error(report ?? (await describeAll())));
    const close = async (): Promise<void> => {
      report = await describeAll();
      await context.close();
      await harness.close();
      rmSync(dir, { recursive: true, force: true });
    };

    try {
      const { panel, bootMs, kernelMs } = await openPanel(context, harness.url, options, opened);
      return {
        ...panel,
        payloadDir: dir,
        bootMs,
        kernelMs,
        another: async () => (await openPanel(context, harness.url, options, opened)).panel,
        close,
      };
    } catch (e) {
      await close();
      throw e;
    }
  };
}
