/**
 * Getting an engine, from inside the extension host.
 *
 * The companion is a retrieval layer, not an engine (D80): this is the whole of what makes it one.
 * It finds a Node, hands that Node to the wrapper's own acquisition code, and reports — it never
 * harvests, injects or reads a manifest itself.
 *
 * Nothing here imports `vscode`. What it needs from the editor arrives as `Editor`, and what it
 * needs from the world arrives as functions, so the sequence is driven by vitest rather than
 * inferred from a live run.
 */
import { CLAUDE_CODE, type Editor } from "./editor.ts";
import { type Probe, resolveNode, UnusableNodeError, type UsableNode } from "./node.ts";
import { type Reload, reloadWanted } from "./reload.ts";
import type { Stamps, WatchReason } from "./watch.ts";

/**
 * The wrapper's half, narrowed to what this file calls. Injected, so a test spawns nothing.
 *
 * `version` is not optional here though it is optional there, and that is the point. The wrapper
 * defaults it by reading `../package.json` beside its own module, which is right for an npm install
 * and wrong inside a VSIX: bundling rewrites that to the extensions directory, where no manifest
 * exists, so the default throws on the first run of every companion. The version the companion
 * should use is the one VS Code already hands it, so it is passed rather than discovered.
 */
export interface Acquisition {
  updateEngine(options: AcquisitionOptions): Promise<{
    readonly outcome: string;
    readonly to?: string;
    readonly reason?: string;
    readonly by?: string;
  }>;
  ensureEngine(
    options: AcquisitionOptions,
  ): Promise<{ readonly version: string; readonly entry: string }>;
}

interface AcquisitionOptions {
  readonly nodePath: string;
  /** What the Node at `nodePath` said it is, which a move is held to the engine's floor with. */
  readonly nodeVersion: string;
  readonly label: string;
  readonly version: string;
}

export interface AcquireOptions {
  readonly editor: Editor;
  readonly acquisition: Acquisition;
  readonly exists: (path: string) => boolean;
  /** This extension's own version, from the manifest VS Code read. Never discovered from disk. */
  readonly version: string;
  /** Why this run is happening, which is what decides whether a reload is offered (D82). */
  readonly reason: WatchReason;
  /** The watcher's own sampling, read either side of the install to see what the engine moved. */
  readonly stamps: (path: string | undefined) => Stamps;
  /**
   * Run the engine and hand back every line it wrote, then its exit code.
   *
   * The wrapper's own `run` inherits stdio, which is right for a terminal and wrong here: in the
   * extension host that goes to a stream VS Code keeps no log of, so the engine's whole report —
   * the one thing a person needs when it exits non-zero — was discarded, while the status bar said
   * to go and read it (P8).
   */
  readonly runEngine: (
    nodePath: string,
    entry: string,
    argv: readonly string[],
    onLine: (line: string) => void,
  ) => Promise<number>;
  /** Asks the Node found what it really is, so a shim is never what runs (`resolveNode`). */
  readonly probe: Probe;
  /** The floor a Node version falls below: the wrapper's reading of this companion's `engines.node`. */
  readonly belowFloor?: (version: string) => string | null;
  readonly env?: NodeJS.ProcessEnv;
  readonly platform?: NodeJS.Platform;
}

/** How this process names itself in the home lock, for whoever is waiting on it (D80). */
export const LABEL = "the Rigline companion extension";

/** An engine entry spawned in place of the acquired one, for developing Rigline (D94). */
export const ENGINE_SETTING = "enginePath";

/** Says *needs you* for what only a release can fix as well, for whoever makes the release (D153). */
export const ALERTS_SETTING = "maintainerAlerts";

/** The engine version this profile's last update failed to install, so a repeat is told (D145). */
export const ENGINE_FAILURE_KEY = "rigline.engineFailure";

type Runnable = { readonly version: string; readonly entry: string };

/**
 * The engine `rigline.enginePath` names, or undefined when it is unset. Its path stands where a
 * version would, since nothing here reads its manifest. A path that is not there throws: falling
 * back to the acquired engine is the silent swap D94 removes.
 */
function namedEngine(editor: Editor, exists: (path: string) => boolean): Runnable | undefined {
  const entry = editor.setting(ENGINE_SETTING)?.trim();
  if (entry === undefined) return undefined;
  if (!exists(entry)) {
    throw new Error(
      `\`rigline.${ENGINE_SETTING}\` names ${entry}, which does not exist. Build it, or clear ` +
        "the setting to run the released engine.",
    );
  }
  editor.log(`engine: ${entry}, from \`rigline.${ENGINE_SETTING}\`, which is never updated`);
  return { version: entry, entry };
}

/** A status line as shown: marked while a named engine runs, which otherwise looks released (D94). */
export function marked(
  text: string,
  tooltip: string,
  named: string | undefined,
): { readonly text: string; readonly tooltip: string } {
  if (named === undefined) return { text, tooltip };
  return {
    text: `${text} (dev)`,
    tooltip: `${tooltip}\n\nEngine: ${named}, from \`rigline.${ENGINE_SETTING}\``,
  };
}

/** The Node and the engine a run used, which the look at the profiles after it runs (D144). */
export interface Runner {
  readonly nodePath: string;
  readonly entry: string;
}

export type AcquireResult =
  /** `reload` is what this window needs to show it, which is usually nothing (D82). */
  | {
      readonly kind: "injected";
      readonly engine: string;
      readonly reload: Reload | null;
      readonly runner: Runner;
    }
  /**
   * The engine wants a person. It may still have injected — a non-zero exit means somebody is
   * needed, not that nothing happened — so this carries a reload too, decided from the bytes.
   */
  | {
      readonly kind: "attention";
      readonly message: string;
      readonly reload: Reload | null;
      readonly runner: Runner;
    }
  /** A version of Claude Code has no Rigline in it until a release can read it (D153). */
  | { readonly kind: "behind"; readonly reload: Reload | null; readonly runner: Runner }
  /** The engine ran and had nothing to inject into. Not a failure, and not a success either. */
  | { readonly kind: "waiting"; readonly engine: string; readonly runner: Runner }
  | { readonly kind: "no-node"; readonly message: string }
  | { readonly kind: "failed"; readonly message: string };

/** The major of a version, or null when it has none to read. */
function majorOf(version: string): string | null {
  return /^(\d+)\./.exec(version)?.[1] ?? null;
}

/**
 * Bring the engine up to date and re-inject, reporting through the editor as it goes.
 *
 * Never throws. This runs unattended on every extension update, and a rejected promise in an
 * activation handler is a thing the user never sees — which is the silent failure the whole
 * milestone exists to remove (P8). Every exit is a result somebody can read.
 */
export async function acquireAndInject(options: AcquireOptions): Promise<AcquireResult> {
  const { editor, acquisition, exists, version, reason, stamps, runEngine } = options;

  let node: UsableNode;
  try {
    node = await usableNode(options);
    const by = node.source === "setting" ? "setting" : "PATH";
    const as = node.found === node.path ? "" : ` as ${node.found}`;
    editor.log(`Node: ${node.path}, ${node.version} (found by ${by}${as})`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const old = error instanceof UnusableNodeError && error.floor !== null;
    editor.status("attention", old ? "Rigline: Node too old" : "Rigline: no Node", message);
    editor.log(message);
    return { kind: "no-node", message };
  }

  const nodePath = node.path;
  try {
    const named = namedEngine(editor, exists);
    const { engine, majorAhead, belowFloor, stuck } =
      named === undefined
        ? await acquired(editor, acquisition, {
            nodePath,
            nodeVersion: node.version,
            label: LABEL,
            version,
          })
        : { engine: named, majorAhead: null, belowFloor: null, stuck: null };
    const runner: Runner = { nodePath, entry: engine.entry };
    editor.status("working", "Rigline: injecting", `Running ${engine.version}`);
    const before = stamps(editor.extensionPath(CLAUDE_CODE));
    // `--companion`, so a `restore` holds until a person puts Rigline back (D111).
    const said: string[] = [];
    const code = await runEngine(nodePath, engine.entry, ["install", "--companion"], (line) => {
      said.push(line);
      editor.log(line);
    });

    // Asked of the editor, never the exit code: `install` answers an absent Claude Code with 1, and
    // engines have answered it with 0, so the code would say either a person or green (P8).
    const path = editor.extensionPath(CLAUDE_CODE);
    if (path === undefined) {
      editor.status(
        "idle",
        "Rigline: no Claude Code",
        "Rigline is ready, and will inject as soon as the Claude Code extension is installed.",
      );
      editor.log("nothing to inject into: the Claude Code extension is not installed");
      return { kind: "waiting", engine: engine.version, runner };
    }

    // Decided from the bytes and never from the exit code, so it is right against an engine that
    // predates any of this (D82). An engine that refused moved nothing and offers nothing; one
    // that wants a person may still have injected, and that window is still stale.
    const reload = reloadWanted({
      reason: reason.kind,
      before,
      after: stamps(path),
      active: editor.extensionActive(CLAUDE_CODE),
    });
    if (reload !== null) editor.log(`this window loaded Claude Code unpatched: ${reload} reload`);

    if (majorAhead !== null) {
      // The wrapper refuses another major, so this companion stays on the old engine for good (D99).
      const message =
        `Rigline ${majorAhead} is a new major version, which this companion cannot run. ` +
        "Run `npm i -g rigline@latest`, then `rigline install`.";
      editor.status("attention", "Rigline: needs you", message);
      editor.log(message);
      return { kind: "attention", message, reload, runner };
    }

    if (belowFloor !== null) {
      // Green here would be this companion and its engine stopping where they are, unseen (D116).
      const message =
        `${belowFloor} Set \`rigline.nodePath\` to it if it is not first on PATH, then reload ` +
        "the window.";
      editor.status("attention", "Rigline: needs you", message);
      return { kind: "attention", message, reload, runner };
    }

    const { needs, waiting } = reported(said);
    const reasons = [...(code === 0 ? [] : needs), ...(editor.flag(ALERTS_SETTING) ? waiting : [])];
    if (code !== 0) editor.log(`the engine exited ${code}; what it said is above`);
    if (reasons.length > 0) {
      // The tooltip says why itself, since it cannot point at the output the way a log line can.
      const message = listed(reasons);
      editor.status("attention", "Rigline: needs you", message);
      return { kind: "attention", message, reload, runner };
    }

    if (code !== 0 && waiting.length === 0) {
      // A crash, which is Rigline's bug and nothing a person can end.
      const message = `The engine exited ${code} without saying why.`;
      editor.status("attention", "Rigline: failed", message);
      return { kind: "attention", message, reload, runner };
    }

    if (stuck !== null) {
      // Green here would be this engine staying where it is for good, unseen (D145).
      editor.status("attention", "Rigline: needs you", stuck);
      editor.log(stuck);
      return { kind: "attention", message: stuck, reload, runner };
    }

    if (code !== 0) {
      // Green would be false, since a panel has no Rigline in it (P8). After `stuck`, which says the
      // release is not coming by itself.
      editor.status(
        "idle",
        "Rigline: waiting for an update",
        "This Rigline cannot read a version of Claude Code installed here, so that version's panel " +
          "has no Rigline in it. Rigline updates itself, and puts itself back once a release can " +
          "read it. There is nothing for you to do; the Rigline output has the rest.",
      );
      return { kind: "behind", reload, runner };
    }

    const also =
      waiting.length === 0 ? "" : "\n\nThe Rigline output lists what waits on a release.";
    // A version patched behind this window must not look like steady state (D85).
    if (reason.kind === "moved") {
      editor.status(
        "ready",
        "Rigline: ready to restart",
        `Injected by engine ${engine.version} into the newly installed Claude Code. This window ` +
          `keeps running the old one until you restart extensions or reload the window.${also}`,
      );
    } else {
      editor.status("ok", "Rigline", `Injected by engine ${engine.version}${also}`);
    }
    return { kind: "injected", engine: engine.version, reload, runner };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    editor.status("attention", "Rigline: failed", message);
    editor.log(message);
    return { kind: "failed", message };
  }
}

/**
 * The acquired engine, moved first if its tag has, and why it was not moved where a person has to
 * do something about it: the version of a newer major the wrapper refused, the Node floor it was
 * withheld by, or one version failing to install on two runs.
 */
async function acquired(
  editor: Editor,
  acquisition: Acquisition,
  options: AcquisitionOptions,
): Promise<{
  readonly engine: Runnable;
  readonly majorAhead: string | null;
  readonly belowFloor: string | null;
  readonly stuck: string | null;
}> {
  editor.status("working", "Rigline: updating", "Checking for a newer Rigline engine");
  const update = await acquisition.updateEngine(options);
  editor.log(`engine: ${update.outcome}${update.to === undefined ? "" : ` ${update.to}`}`);
  let majorAhead: string | null = null;
  let belowFloor: string | null = null;
  let stuck: string | null = null;
  if (update.outcome === "withheld") {
    editor.log(`engine update withheld: ${update.reason ?? "no reason given"}`);
    if (update.by === "node") belowFloor = update.reason ?? null;
  }
  if (update.outcome === "failed") {
    // Reported, not thrown, and not fatal: a contended lock lands here, and the right answer is
    // to carry on with the engine already present rather than to give up on this update (D80).
    editor.log(`engine update did not happen: ${update.reason ?? "no reason given"}`);
    const theirs = update.to === undefined ? null : majorOf(update.to);
    if (theirs !== null && theirs !== majorOf(options.version)) majorAhead = update.to ?? null;
    // No `to` is a registry not reached, and a held lock is another run doing this one (D145).
    else if (update.to !== undefined && update.by !== "lock") {
      if (editor.remembered(ENGINE_FAILURE_KEY) === update.to) {
        const first = (update.reason ?? "").split(/\r?\n/)[0]?.replace(/\.$/, "");
        stuck =
          `Rigline's engine has failed to move to ${update.to} twice` +
          `${first ? `: ${first}` : ""}. The Rigline output has the rest.`;
      } else {
        await editor.remember(ENGINE_FAILURE_KEY, update.to);
      }
    }
  }
  if (["moved", "installed", "current"].includes(update.outcome)) {
    if (editor.remembered(ENGINE_FAILURE_KEY) !== undefined) {
      await editor.remember(ENGINE_FAILURE_KEY, undefined);
    }
  }
  return { engine: await acquisition.ensureEngine(options), majorAhead, belowFloor, stuck };
}

export interface ShowPluginsOptions {
  readonly editor: Editor;
  readonly ensureEngine: Acquisition["ensureEngine"];
  readonly exists: (path: string) => boolean;
  readonly version: string;
  readonly runEngine: AcquireOptions["runEngine"];
  readonly probe: Probe;
  readonly belowFloor?: AcquireOptions["belowFloor"];
  readonly env?: NodeJS.ProcessEnv;
  readonly platform?: NodeJS.Platform;
}

/**
 * The palette command: the engine's own `list`, piped into the output channel.
 *
 * Never touches the status item: that line reports the watcher's own health, and a one-off command
 * failing here is a different kind of thing than the background flow needing a person.
 */
export async function showPlugins(options: ShowPluginsOptions): Promise<void> {
  await onDisk(options, ["list"]);
}

export interface SaveLayoutOptions extends ShowPluginsOptions {
  /** A Save link's payload, which the engine checks and the companion never reads (D93). */
  readonly payload: string;
}

/** How the engine prints a problem a person has to fix, which is how a refusal reaches here. */
const ENGINE_PROBLEM = "rigline: ";

/** What the engine's report asks of the person, and what it says waits on a release (D153). */
export interface Reported {
  readonly needs: readonly string[];
  readonly waiting: readonly string[];
}

/**
 * The items under the report's two headings, which `formatFlow` writes in
 * `packages/core/src/update/flow.ts`. The refusal the engine ended on is the person's too, which is
 * how a `restore` holding Rigline out arrives (D111): only the last line, since a wait on a lock
 * wears the same prefix.
 */
export function reported(lines: readonly string[]): Reported {
  const needs: string[] = [];
  const waiting: string[] = [];
  let under: string[] | null = null;
  for (const line of lines) {
    if (line === "Needs you:") {
      under = needs;
    } else if (line === "Waiting on a release:") {
      under = waiting;
    } else if (under === null) {
      continue;
    } else if (line.trim() === "") {
      under = null;
    } else if (line.startsWith("  - ")) {
      under.push(line.slice(4));
    } else if (under.length > 0) {
      under[under.length - 1] += ` ${line.trim()}`;
    }
  }
  const last = lines.findLast((line) => line.trim() !== "");
  if (last?.startsWith(ENGINE_PROBLEM)) needs.push(last.slice(ENGINE_PROBLEM.length));
  return { needs, waiting };
}

/** At most five reasons, for a tooltip; the output has the rest. */
function listed(reasons: readonly string[]): string {
  if (reasons.length === 1) return reasons[0] as string;
  const shown = reasons.slice(0, 5).map((reason) => `- ${reason}`);
  if (reasons.length > 5) shown.push(`- and ${reasons.length - 5} more`);
  return shown.join("\n");
}

/**
 * What the engine's lines say a Save did: the reason it refused, or the sentence to show.
 *
 * **The wording is the engine's, and this is the only place that reads it.** This package depends on
 * no Rigline package (D69), so a severity cannot be imported and is matched off the prose instead;
 * the other copy of the rule is beside the engine's save branches in
 * `packages/core/src/engine/main.ts` (`settingsOutcome`, and `layout`'s `verb === "save"`). The
 * engine prints the outcome first, so the first non-empty line is it, and a refusal arrives on the
 * `rigline: ` line. Nothing at all counts as a refusal: a save that printed nothing did not happen.
 */
function saidAboutSave(lines: readonly string[]): { refused: string } | { outcome: string } {
  const first = lines.find((line) => line.trim() !== "") ?? "";
  if (first === "" || first.startsWith(ENGINE_PROBLEM)) {
    const reason = first.slice(ENGINE_PROBLEM.length).replace(/^not saved: /, "");
    return { refused: reason || "the engine said nothing; the Rigline output has the rest" };
  }
  return { outcome: first.charAt(0).toUpperCase() + first.slice(1) };
}

/**
 * A Save link from the panel: run the engine's verb with its payload, and say how it went in a
 * notification. A refusal, a save over somebody else's change, and a section skipped are all
 * warnings, since a person needs to know any of them (D92). Never awaits a notification: one stands
 * until it is dismissed, and every save after this one waits for this one to finish.
 *
 * The outcome is not the last line the engine writes — the re-injection's report follows it — so
 * what makes a warning is read off the outcome itself, never off what came after.
 */
async function reportSave(
  options: SaveLayoutOptions,
  argv: readonly string[],
  subject: string,
): Promise<void> {
  const lines = await onDisk(options, argv);
  if (lines === null) return;
  const said = saidAboutSave(lines);
  if ("refused" in said) {
    void options.editor.ask("warn", `${subject} not saved: ${said.refused}`);
    return;
  }
  const wanted = /over a change|skipped/.test(said.outcome);
  void options.editor.ask(wanted ? "warn" : "info", said.outcome);
}

export async function saveLayout(options: SaveLayoutOptions): Promise<void> {
  await reportSave(options, ["layout", "save", options.payload], "The layout was");
}

export async function saveSettings(options: SaveLayoutOptions): Promise<void> {
  await reportSave(options, ["settings", "save", options.payload], "The settings were");
}

/**
 * Finds a Node and the engine already on disk and runs `argv` with it, for a one-off command. No
 * `updateEngine`: a command a person gave has no business reaching npm for a newer engine, and
 * `ensureEngine` alone is a local read when one is on disk (8c). Every failure is said in a
 * notification rather than thrown. The lines the engine wrote, or null where it never ran.
 */
async function onDisk(
  options: ShowPluginsOptions,
  argv: readonly string[],
): Promise<readonly string[] | null> {
  const { editor, ensureEngine, exists, version, runEngine } = options;

  let node: UsableNode;
  try {
    node = await usableNode(options);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    editor.log(message);
    void editor.ask("warn", message);
    return null;
  }

  try {
    const engine =
      namedEngine(editor, exists) ??
      (await ensureEngine({
        nodePath: node.path,
        nodeVersion: node.version,
        label: LABEL,
        version,
      }));
    const lines: string[] = [];
    await runEngine(node.path, engine.entry, argv, (line) => {
      lines.push(line);
      editor.log(line);
    });
    return lines;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    editor.log(message);
    void editor.ask("warn", message);
    return null;
  }
}

/** The Node every spawn runs, from the setting or PATH, asked what it really is. */
function usableNode(
  options: Pick<AcquireOptions, "editor" | "exists" | "probe" | "belowFloor" | "env" | "platform">,
): Promise<UsableNode> {
  const { editor, exists, probe, belowFloor, env, platform } = options;
  return resolveNode({
    setting: editor.setting("nodePath"),
    exists,
    probe,
    belowFloor,
    ...(env === undefined ? {} : { env }),
    ...(platform === undefined ? {} : { platform }),
  });
}
