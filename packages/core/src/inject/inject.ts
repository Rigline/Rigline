/**
 * The installer: injects the loader into one extension directory's webview bundle, keeps its
 * identifier tables and plugin registry current, applies declared host patches, and restores an
 * extension to the bytes it shipped with.
 *
 * Every read and write of a bundle here is over Buffers, never through a string encoding: this
 * repo's fixtures deliberately carry CRLF line endings and non-ASCII bytes to keep that honest,
 * because a round trip through `"utf8"` or `"latin1"` text would rewrite line endings on Windows
 * and turn a two-line patch into a diff nobody could audit (D37).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, posix, relative, sep } from "node:path";
import {
  capabilityViolation,
  elementGaps,
  type IdentifierTables,
  optionalGaps,
  RUNTIME_MODULES,
  sharedFields,
} from "@rigline/plugin-api/internal";
import {
  type AnchorOverrideOutcome,
  type AnchorOverrides,
  anchorOverrideOutcomes,
  NO_ANCHOR_OVERRIDES,
} from "../anchors/overrides.ts";
import { writeFileAtomic } from "../atomic.ts";
import { generate } from "../codegen/generate.ts";
import {
  DamagedExtensionError,
  isFilesystemError,
  UnfinishedExtensionError,
  UserError,
} from "../errors.ts";
import {
  HOST_BACKUP,
  HOST_BUNDLE,
  hostBackupIsCurrent,
  isExtensionDir,
  readBundles,
  WEBVIEW_BACKUP,
  WEBVIEW_BUNDLE,
  type WholenessOptions,
  wholenessProblem,
} from "../extension/bundles.ts";
import { leftoverExtensions } from "../extension/locate.ts";
import { harvestAll } from "../layers/index.ts";
import { type PluginsConfig, readConfig } from "../plugins/config.ts";
import {
  bakedSettings,
  bakeRegistry,
  capabilityUseNotes,
  capabilityUseProblems,
  type DiscoveredPlugin,
  declaredPatches,
  discoverPlugins,
  enabledPlugins,
  handWrittenClassNotes,
  isPluginOutput,
  layoutNotes,
} from "../plugins/discover.ts";
import type { BakedPresets } from "../plugins/preset.ts";
import { broadcastName, saveRecord } from "../plugins/save.ts";
import { applyPatches, type PatchOutcome, patchRefusal } from "./hostpatch.ts";
import { importProblem, resolveRuntimeImports } from "./imports.ts";

/**
 * The payload directory, under the extension's `webview/`.
 *
 * **Changing this needs more than changing this.** A directory left by an earlier name is not
 * inert: rolling the old two-line patch back leaves the live bundle with no reference to it, but a
 * webview opened before that rollback still holds the old `pre.js`/`post.js` resolved in its module
 * graph, and they are still on disk — so it goes on running an entire second loader generation, its
 * own observer, devtools hook, bus taps and sweeps, until the window reloads. A rename therefore
 * has to delete the old directory wherever the payload is written or torn down, which is a
 * deliberate deletion by name rather than the cautious refusal `settleWebviewBackup` makes about a
 * directory it cannot attribute.
 */
const DIRNAME = "rigline";

/** The comment that marks the static import. Never trusted on its own (D38) — see `verdict`. */
const MARKER = "/*RIGLINE-PRE*/";

/** Evaluates before the bundle body, so it can wrap `acquireVsCodeApi` before the app's one call to it. */
const PRE_LINE = `import"./${DIRNAME}/pre.js";${MARKER}\n`;
/** Runs after `createRoot().render()`; its own `catch` is what stops a post-hook failure reaching the app. */
const POST_LINE = `\n/*RIGLINE-POST*/import("./${DIRNAME}/post.js").catch((e)=>console.error("[rigline] post-hook",e));\n`;

const PRE_BYTES = Buffer.from(PRE_LINE, "utf8");
const POST_BYTES = Buffer.from(POST_LINE, "utf8");

/** The exact number of bytes one injection adds. Quoted in docs; changing either line changes it. */
export const PATCH_BYTES = PRE_BYTES.byteLength + POST_BYTES.byteLength;

/**
 * `bytes` less Rigline's two lines, however many times they wrap it, or null when they do not. An
 * injection is exactly `PRE + original + POST`, so this is the original without a backup (D111).
 */
export function withoutLoader(bytes: Buffer): Buffer | null {
  let inner = bytes;
  while (
    inner.byteLength >= PATCH_BYTES &&
    inner.subarray(0, PRE_BYTES.byteLength).equals(PRE_BYTES) &&
    inner.subarray(inner.byteLength - POST_BYTES.byteLength).equals(POST_BYTES)
  ) {
    inner = inner.subarray(PRE_BYTES.byteLength, inner.byteLength - POST_BYTES.byteLength);
  }
  return inner === bytes ? null : Buffer.from(inner);
}

/** Whether a bundle still loads the payload, which removing would then blank the panel (D111). */
function importsPayload(bundle: Buffer): boolean {
  return bundle.includes(`./${DIRNAME}/pre.js`) || bundle.includes(`./${DIRNAME}/post.js`);
}

/** `importsPayload` of the file at `path`, and yes when it cannot be read. */
function stillImported(path: string): boolean {
  try {
    return importsPayload(readFileSync(path));
  } catch {
    return true;
  }
}

const PAYLOAD_FILES = ["pre.js", "post.js"];

/** The modules plugins import, copied whole: its shared chunks are named by content hash. */
const RUNTIME_DIR = "runtime";

/** Everything on disk for one installed extension directory, read once and reused. */
export interface Injection {
  readonly ext: string;
  readonly bundle: string;
  readonly backup: string;
  readonly host: string;
  readonly hostBackup: string;
  readonly payloadDir: string;
  readonly markerPresent: boolean;
  readonly backupExists: boolean;
  readonly hostBackupExists: boolean;
}

/** Reads current on-disk state without changing anything. Throws `UserError` outside an extension. */
export function inspect(ext: string): Injection {
  if (!isExtensionDir(ext)) {
    const missing = existsSync(join(ext, WEBVIEW_BUNDLE)) ? "package.json" : WEBVIEW_BUNDLE;
    throw new DamagedExtensionError(ext, `${missing} is missing`);
  }
  const bundle = join(ext, WEBVIEW_BUNDLE);
  const backup = join(ext, WEBVIEW_BACKUP);
  const host = join(ext, HOST_BUNDLE);
  const hostBackup = join(ext, HOST_BACKUP);
  const payloadDir = join(ext, "webview", DIRNAME);
  return {
    ext,
    bundle,
    backup,
    host,
    hostBackup,
    payloadDir,
    markerPresent: readFileSync(bundle).includes(MARKER),
    backupExists: existsSync(backup),
    hostBackupExists: existsSync(hostBackup),
  };
}

export type Verdict = "vanilla" | "patched" | "unknown";

/**
 * The live webview bundle against its backup — never the marker, which is a comment inside bytes
 * a plugin's own host patch or a foreign tool could equally well have left alone or disturbed.
 * `"unknown"` only when there is no backup to compare against at all.
 */
export function verdict(state: Injection): Verdict {
  if (!state.backupExists) return "unknown";
  const live = readFileSync(state.bundle);
  const backup = readFileSync(state.backup);
  return live.equals(backup) ? "vanilla" : "patched";
}

/**
 * The live host bundle against its backup. No backup here means `"vanilla"`, a stronger answer
 * than webview's `"unknown"`: a host backup is written only the moment a patch first applies, so
 * its absence already says nothing has touched `extension.js`.
 */
export function hostVerdict(state: Injection): Verdict {
  if (!state.hostBackupExists) return "vanilla";
  const live = readFileSync(state.host);
  const backup = readFileSync(state.hostBackup);
  return live.equals(backup) ? "vanilla" : "patched";
}

/**
 * Settles the webview backup before anything else reads it, because `generated.js` is harvested
 * from the pristine bundle. In order: no backup yet, so the live bytes become one; backup and live
 * already agree, so there is nothing to do; the live bytes are already this exact loader's patch
 * over the backup, so again nothing to do (the shape a repeated install finds every time); the
 * backup appears inside the live bytes with some other head or tail around it — an older marker
 * text, or a patch this installer did not write — so it is rolled back, leaving whatever used that
 * payload directory unreferenced rather than deleted on the strength of bytes nobody here wrote;
 * otherwise the two share no relation at all, meaning the extension was replaced in place, and the
 * live bytes become the new pristine baseline. Answers whether it rolled a patch back.
 *
 * Whatever becomes the backup is taken without Rigline's own loader, and a backup found carrying it
 * is rewritten without (D111). Before any of the rest, the two shapes an earlier engine's write
 * cut short can leave are put right, since both would otherwise land in a branch that destroys
 * the extension's bytes (D114).
 */
function settleWebviewBackup(state: Injection, log: (line: string) => void): boolean {
  const live = readFileSync(state.bundle);
  const pristine = withoutLoader(live) ?? live;
  if (!state.backupExists) {
    writeFileAtomic(state.backup, pristine);
    return false;
  }
  let backup: Buffer = readFileSync(state.backup);
  const unwrapped = withoutLoader(backup);
  if (unwrapped !== null) {
    backup = unwrapped;
    writeFileAtomic(state.backup, backup);
    log(`${state.backup} carried Rigline's loader; took it out`);
  }
  if (live.equals(backup)) {
    return false;
  }
  const injected = Buffer.concat([PRE_BYTES, backup, POST_BYTES]);
  if (live.equals(injected)) {
    return false;
  }
  if (isStrictPrefix(live, injected) || isStrictPrefix(live, backup)) {
    writeFileAtomic(state.bundle, backup);
    log(`${state.bundle} was cut short while being written; put it back from ${state.backup}`);
    return false;
  }
  if (isStrictPrefix(backup, pristine)) {
    writeFileAtomic(state.backup, pristine);
    log(`${state.backup} was cut short while being written; rewrote it from ${state.bundle}`);
    return false;
  }
  if (live.includes(backup)) {
    writeFileAtomic(state.bundle, backup);
    log(
      `${state.bundle} carried an unrecognised patch; rolled it back from ${state.backup} ` +
        "(any payload directory it used is left in webview/, unreferenced)",
    );
    return true;
  }
  writeFileAtomic(state.backup, pristine);
  return false;
}

/** Whether `part` is the start of `whole` and shorter: what a write cut short leaves. */
function isStrictPrefix(part: Buffer, whole: Buffer): boolean {
  return part.byteLength < whole.byteLength && whole.subarray(0, part.byteLength).equals(part);
}

/** `extension.js` as the extension shipped it, and whether that came from the backup. */
function pristineHost(state: Injection): { readonly bytes: Buffer; readonly fromBackup: boolean } {
  const fromBackup = state.hostBackupExists && hostBackupIsCurrent(state.hostBackup, state.host);
  return { bytes: readFileSync(fromBackup ? state.hostBackup : state.host), fromBackup };
}

/** What each enabled plugin's host patch would do to `ext`, writing nothing: `check`'s half. */
export function hostPatchOutcomes(
  ext: string,
  enabled: readonly DiscoveredPlugin[],
): readonly PatchOutcome[] {
  const declared = declaredPatches(enabled);
  if (declared.length === 0) return [];
  return applyPatches(pristineHost(inspect(ext)).bytes, declared).outcomes;
}

/**
 * Write only when the bytes differ, and answer whether anything was written.
 *
 * The bundle has always worked this way; everything beside it did not, so a run over a version that
 * was already correct rewrote its whole payload — under a live webview, in the companion's case.
 * Comparing content rather than keeping a record of it is what cannot go stale: there is no second
 * copy of the truth to drift from.
 */
function writeIfChanged(path: string, bytes: Buffer): boolean {
  if (existsSync(path) && readFileSync(path).equals(bytes)) return false;
  writeFileAtomic(path, bytes);
  return true;
}

/** The files under `dir` that `admit` accepts, relative to it. */
function filesUnder(dir: string, admit: (name: string) => boolean): readonly string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)))
    .filter(admit);
}

/**
 * Bring `dest` to match `src`, file by file, passing each file's bytes through `transform`.
 *
 * Not `rmSync` and copy, which is the one write that makes an enabled plugin briefly absent from a
 * directory a live panel may be reading, and which happened on every run whether anything had
 * changed or not.
 */
function syncDir(
  src: string,
  dest: string,
  admit: (name: string) => boolean = () => true,
  transform: (name: string, bytes: Buffer) => Buffer = (_name, bytes) => bytes,
): boolean {
  const wanted = filesUnder(src, admit);
  let wrote = false;
  for (const name of wanted) {
    const to = join(dest, name);
    mkdirSync(dirname(to), { recursive: true });
    if (writeIfChanged(to, transform(name, readFileSync(join(src, name))))) wrote = true;
  }
  const keep = new Set(wanted);
  for (const name of existsSync(dest) ? filesUnder(dest, admit) : []) {
    if (keep.has(name)) continue;
    rmSync(join(dest, name), { force: true });
    wrote = true;
  }
  return wrote;
}

/** A manifest's `entry` as a posix path relative to the plugin's directory. */
function entryPath(entry: string): string {
  return posix.normalize(entry.replaceAll("\\", "/"));
}

/**
 * The entry's bytes with its runtime imports pointed at the payload, `payloadPath` being where it
 * lands inside the payload directory. The bytes untouched when there is nothing to point, or when
 * the entry cannot be read, which the plugin's verdict reports.
 */
function withRuntimeImports(bytes: Buffer, payloadPath: string): Buffer {
  const source = bytes.toString("utf8");
  let resolved: string;
  try {
    resolved = resolveRuntimeImports(source, payloadPath).source;
  } catch {
    return bytes;
  }
  return resolved === source ? bytes : Buffer.from(resolved, "utf8");
}

/** Why a plugin's entry cannot load here because of what it imports, or null. */
function entryImportProblem(p: DiscoveredPlugin): string | null {
  const path = join(p.dir, entryPath(p.manifest.entry));
  return existsSync(path) ? importProblem(readFileSync(path, "utf8")) : null;
}

export interface InstallOptions {
  readonly payloadDir: string;
  readonly plugins?: {
    readonly roots: readonly string[];
    readonly last?: readonly string[];
    /** Which of `roots` is core's bundled set, so overriding one is not reported as a collision. */
    readonly bundledRoot?: string;
    /** Which of `roots` holds the plugins the person added, whose refusal needs them (D153). */
    readonly addedRoot?: string;
    readonly configPath: string;
    /** `~/.rigline/token`, made if absent and baked for the panel's Save (D93). Absent bakes none. */
    readonly tokenPath?: string;
  };
  /**
   * `~/.rigline/anchors.json`, already read (D44). Absent means the shipped table, which is what a
   * test wants and what any caller with no interest in user state gets. The flow reads the file
   * once and passes it down here, the way it owns the baseline path.
   */
  readonly anchors?: AnchorOverrides;
  /**
   * `config.yaml`, already read, which the flow does once for every version. Absent, `install` reads
   * `plugins.configPath` itself, before it writes anything.
   */
  readonly config?: PluginsConfig;
  /**
   * The presets to bake, already read, which the flow does once for every version as it does
   * `config` (D133). Absent bakes none, for a direct caller with no interest in user state; the
   * flow always passes them, including for `--ext`, which bakes the person's layout too.
   */
  readonly presets?: BakedPresets;
  /** The stability sample's timings. Injected only so a test can drive the refusal it produces. */
  readonly wholeness?: WholenessOptions;
  readonly log?: (line: string) => void;
}

/** One enabled plugin's verdict against the tables harvested from this extension directory (D43). */
export interface PluginVerdict {
  readonly plugin: string;
  /** Whether the person added it, so that updating it or switching it off is theirs to do (D153). */
  readonly added: boolean;
  /**
   * Why it will not load on this version, or null: the identifier that is gone, or an import the
   * panel does not provide.
   */
  readonly refusal: string | null;
  /** Optional declarations and element placements this version cannot honour: what it will load without. */
  readonly missingOptional: readonly string[];
  /** Raw `cls()` pairs declared: the dependencies no anchor-table fix can reach (D44). */
  readonly rawClasses: number;
}

export interface InstallReport {
  readonly ext: string;
  readonly version: string;
  readonly action: "injected" | "refreshed";
  /** Whether anything a panel or the extension host reads was written: what a reload is owed for. */
  readonly wrote: boolean;
  readonly hostChanged: boolean;
  /** Whether the bundle carried a patch this installer did not write, now rolled back. */
  readonly rolledBack: boolean;
  readonly patchOutcomes: readonly PatchOutcome[];
  readonly enabled: readonly string[];
  readonly disabled: readonly string[];
  readonly notes: readonly string[];
  /** A plugin calling a switch it never declared, which will disable it: the plain report's (W21). */
  readonly problems: readonly string[];
  /** Discovery and `config.yaml` problems, the same for every version. */
  readonly configNotes: readonly string[];
  /** Why the panel's Save is off, when the token file is unusable (D93). */
  readonly tokenProblem: string | null;
  /** Plugins not loaded because their manifest does not hold, the same for every version (P3). */
  readonly unloaded: readonly string[];
  /** Every enabled plugin, checked against this directory's tables before anything was written. */
  readonly verdicts: readonly PluginVerdict[];
  /** Each local anchor override, and what this version's class map makes of it (D44). */
  readonly anchorOverrides: readonly AnchorOverrideOutcome[];
}

/**
 * Every enabled plugin's verdict against one version's tables and host patches (D43, D98).
 *
 * The same checks the kernel makes at load, in its order: a required host patch that did not apply,
 * then `capabilityViolation`. Asked here so a person learns from the install rather than from a
 * console line after a reload — and so the identifier name reaches the plugin's maintainer in a bug
 * report instead of "it stopped working". An optional patch that did not apply is a gap.
 *
 * It changes nothing. A refused plugin is still copied and still baked into the registry, and the
 * kernel refuses it at load exactly as it would have: enforcement stays in one place, and a plugin
 * quietly missing from the panel is worse than one the probe can name and explain. Never a reason
 * to block the install (D27).
 */
export function pluginVerdicts(
  enabled: readonly DiscoveredPlugin[],
  tables: IdentifierTables,
  patches: readonly PatchOutcome[] = [],
  addedRoot?: string,
): PluginVerdict[] {
  return enabled.map((p) => ({
    plugin: p.name,
    added: p.root === addedRoot,
    refusal:
      patchRefusal(p.name, patches) ??
      capabilityViolation(p.manifest.uses, tables) ??
      entryImportProblem(p),
    missingOptional: [
      ...optionalGaps(p.manifest.uses, tables),
      ...elementGaps(p.manifest.elements, tables),
      ...patches
        .filter((o) => o.plugin === p.name && !o.required && !o.applied)
        .map((o) => `its host patch did not apply: ${o.reason}`),
    ],
    rawClasses: Object.values(p.manifest.uses.classes).reduce((n, l) => n + l.length, 0),
  }));
}

/**
 * Installs or refreshes the loader in one extension directory. See the module comment and
 * docs/host.md for the full step order; in brief: settle the webview backup, harvest, copy the
 * payload and write this directory's identifier tables, apply and bake any declared host patches,
 * and only then decide whether the two-line patch itself needs writing at all.
 */
export function install(ext: string, options: InstallOptions): InstallReport {
  const log = options.log ?? (() => {});

  for (const file of [...PAYLOAD_FILES, ...Object.values(RUNTIME_MODULES)]) {
    if (!existsSync(join(options.payloadDir, file))) {
      throw new UserError(`payload is missing ${file}: ${options.payloadDir}`);
    }
  }
  // A `config.yaml` that does not hold stops the run here, with nothing written (D110).
  const plugins = options.plugins && {
    ...options.plugins,
    config: options.config ?? readConfig(options.plugins.configPath),
  };

  // Before anything is read or written. `settleWebviewBackup` makes live bytes the pristine backup
  // whenever there is no backup yet — which is every new version's directory — so an install that
  // races VS Code's own records a fragment as the only copy of what a restore could return to, and
  // says nothing (D81).
  const whole = wholenessProblem(ext, options.wholeness ?? {});
  if (whole?.kind === "damaged") throw new DamagedExtensionError(ext, whole.problem);
  if (whole !== null) {
    throw new UnfinishedExtensionError(
      `${ext} is not finished being written: ${whole.problem}. Something is writing it; try ` +
        "again in a moment. Nothing was changed.",
    );
  }

  const state = inspect(ext);

  // The identifiers a plugin declares against are harvested from the pristine bundle, so the
  // backup must be trustworthy before anything reads it.
  const rolledBack = settleWebviewBackup(state, log);

  // Before any write, so a version Rigline cannot read keeps whatever injection it had whole (D104).
  const overrides = options.anchors ?? NO_ANCHOR_OVERRIDES;
  const harvest = harvestAll(readBundles(ext));
  // The merged table, so an override reaches the `generated.js` the loader reads rather than only
  // the report about it.
  const generated = generate(harvest, overrides.table);

  mkdirSync(state.payloadDir, { recursive: true });
  // The payload lands before the bundle is ever patched: a static import pointing at a file that
  // is not there yet blanks the panel on the very next reload.
  let wrotePayload = false;
  for (const file of PAYLOAD_FILES) {
    const from = readFileSync(join(options.payloadDir, file));
    if (writeIfChanged(join(state.payloadDir, file), from)) wrotePayload = true;
  }
  if (syncDir(join(options.payloadDir, RUNTIME_DIR), join(state.payloadDir, RUNTIME_DIR))) {
    wrotePayload = true;
  }
  if (writeIfChanged(join(state.payloadDir, "generated.js"), Buffer.from(generated.runtime))) {
    wrotePayload = true;
  }
  log(generated.counts);

  let hostChanged = false;
  let patchOutcomes: readonly PatchOutcome[] = [];
  let enabledNames: readonly string[] = [];
  let disabledNames: readonly string[] = [];
  const notes: string[] = [];
  let problems: readonly string[] = [];
  const configNotes: string[] = [];
  let tokenProblem: string | null = null;
  const unloaded: string[] = [];
  let verdicts: readonly PluginVerdict[] = [];

  if (plugins) {
    const { roots, last, bundledRoot, addedRoot, config, tokenPath } = plugins;
    const note = (line: string): void => {
      configNotes.push(line);
    };
    const discovered = discoverPlugins(roots, {
      last,
      bundledRoot,
      log: note,
      refuse: (line) => unloaded.push(line),
    });
    const enabled = enabledPlugins(discovered, config, note);
    configNotes.push(...layoutNotes(config, enabled));
    const settings = bakedSettings(config, enabled);
    configNotes.push(...settings.notes);
    enabledNames = enabled.map((p) => p.name);
    const enabledSet = new Set(enabledNames);
    disabledNames = discovered.filter((p) => !enabledSet.has(p.name)).map((p) => p.name);

    const declared = declaredPatches(enabled);
    const hostLive = readFileSync(state.host);
    const pristine = pristineHost(state);

    const { bytes: hostBytes, outcomes } = applyPatches(pristine.bytes, declared);
    patchOutcomes = outcomes;

    if (!pristine.fromBackup && outcomes.some((o) => o.applied)) {
      // A patch is about to land and the backup does not already hold this build's pristine
      // bytes — either there was none, or it belonged to a build extension.js has since replaced.
      writeFileAtomic(state.hostBackup, pristine.bytes);
    }
    if (!hostBytes.equals(hostLive)) {
      writeFileAtomic(state.host, hostBytes);
      hostChanged = true;
      log("extension.js rewritten");
    }
    // The plugin's name, not its `why`: the rationale is a paragraph, it is the same paragraph on
    // every installed version, and `doctor` already carries it in full for the one case — a panel
    // behaving oddly — where somebody wants to read it.
    for (const outcome of outcomes) {
      log(
        outcome.applied
          ? `patched extension.js for ${outcome.plugin}`
          : `patch NOT applied for ${outcome.plugin}: ${outcome.reason}`,
      );
    }

    const pluginsOut = join(state.payloadDir, "plugins");
    mkdirSync(pluginsOut, { recursive: true });
    for (const p of enabled) {
      const entry = entryPath(p.manifest.entry);
      const payloadPath = `plugins/${p.name}/${entry}`;
      const rewrite = (name: string, bytes: Buffer): Buffer =>
        name.split(sep).join("/") === entry ? withRuntimeImports(bytes, payloadPath) : bytes;
      if (syncDir(p.dir, join(pluginsOut, p.name), isPluginOutput, rewrite)) wrotePayload = true;
    }
    // A plugin switched off or removed leaves a directory that the baked registry no longer names;
    // it would load nothing, and it would also be the only stale thing left behind.
    const wanted = new Set(enabled.map((p) => p.name));
    for (const entry of readdirSync(pluginsOut, { withFileTypes: true })) {
      if (!entry.isDirectory() || wanted.has(entry.name)) continue;
      rmSync(join(pluginsOut, entry.name), { recursive: true, force: true });
      wrotePayload = true;
    }
    const save =
      tokenPath === undefined
        ? null
        : saveRecord(tokenPath, (line) => {
            tokenProblem = line;
          });
    const baked = Buffer.from(
      bakeRegistry(
        enabled,
        outcomes,
        config.layout,
        save,
        options.presets,
        settings.settings,
        { model: config.model, editor: config.editor },
        save?.token ? broadcastName(save.token) : null,
        {
          ...(addedRoot === undefined ? {} : { addedRoot }),
          overridden: options.anchors?.names ?? [],
        },
      ),
    );
    if (writeIfChanged(join(state.payloadDir, "registry.js"), baked)) wrotePayload = true;

    // Before the notes, because this is the one report that says whether a plugin will work here.
    verdicts = pluginVerdicts(enabled, generated.tables, outcomes, addedRoot);
    for (const verdict of verdicts) {
      if (verdict.refusal)
        log(`${verdict.plugin}: REFUSED on ${generated.tables.version} — ${verdict.refusal}`);
      for (const gap of verdict.missingOptional) {
        log(`${verdict.plugin}: loads without an optional dependency — ${gap}`);
      }
      if (verdict.rawClasses > 0) {
        log(
          `${verdict.plugin}: ${verdict.rawClasses} raw class pair(s), which no anchor-table fix can repair`,
        );
      }
    }

    problems = capabilityUseProblems(enabled);
    notes.push(...capabilityUseNotes(enabled));
    notes.push(...handWrittenClassNotes(enabled, generated.tables));
    for (const shared of sharedFields(
      enabled.map((p) => ({ name: p.name, rewrites: p.manifest.uses.rewrites })),
    )) {
      notes.push(
        `${shared.type}.${shared.field} is rewritten by ${shared.plugins.join(", then ")}`,
      );
    }
    for (const note of notes) log(`capability declaration: ${note}`);
  }

  // Only now decide whether the bundle itself needs the two-line patch. `settleWebviewBackup`
  // leaves the live bytes in exactly one of two shapes: equal to the backup (nothing installed
  // yet), or equal to this loader's own patch over the backup (already installed). Rebuilding the
  // payload and reloading the webview is the whole development loop, so the second case rewrites
  // nothing.
  const backup = readFileSync(state.backup);
  const live = readFileSync(state.bundle);
  const alreadyPatched = live.equals(Buffer.concat([PRE_BYTES, backup, POST_BYTES]));
  if (!alreadyPatched) {
    writeFileAtomic(state.bundle, Buffer.concat([PRE_BYTES, backup, POST_BYTES]));
    log(`injected (${PATCH_BYTES} bytes added)`);
  }

  return {
    ext,
    version: generated.tables.version,
    action: alreadyPatched ? "refreshed" : "injected",
    wrote: !alreadyPatched || wrotePayload || hostChanged,
    hostChanged,
    rolledBack,
    patchOutcomes,
    enabled: enabledNames,
    disabled: disabledNames,
    notes,
    problems,
    configNotes,
    tokenProblem,
    unloaded,
    verdicts,
    anchorOverrides: anchorOverrideOutcomes(harvest.classes, overrides),
  };
}

export interface RestoreResult {
  readonly ext: string;
  /** The webview side: whether the panel is back on the extension's own bytes. */
  readonly restored: boolean;
  /** Not a whole extension, and nothing of Rigline's in it: nothing to restore, and no failure. */
  readonly skipped?: boolean;
  readonly reason?: string;
  /** How a restore without a trustworthy backup got there, which is worth a person knowing (D111). */
  readonly note?: string;
  /**
   * Why `extension.js` could not be put back, when it had a backup and the revert failed.
   *
   * Reported apart from `reason` because the two failures cost different things and are recovered
   * differently: a webview that cannot be restored is a panel that may not render, and a host bundle
   * that cannot be restored is an extension host still running a plugin's substitution after a
   * command that said it had undone it. Absent in the ordinary case, which is that nothing ever
   * patched the host bundle, so there was no backup and nothing to put back.
   */
  readonly hostReason?: string;
}

/**
 * Copies `backupPath` over `target` and re-reads it to confirm the bytes actually match.
 *
 * An I/O failure is returned, never thrown. Restoring is the recovery path and runs against an
 * editor that may still be holding these files open, so a write refused by the platform is an
 * expected outcome rather than an exceptional one — and a throw here would abort `restoreAll` part
 * way through, stranding every directory after the one that failed, which is the opposite of what
 * that function promises.
 */
function revert(target: string, backupPath: string): Reverted {
  if (!existsSync(backupPath)) {
    return { ok: false, reason: `no backup at ${backupPath}` };
  }
  try {
    return writeConfirmed(target, readFileSync(backupPath), backupPath);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { ok: false, reason: `could not read ${backupPath}: ${detail}` };
  }
}

interface Reverted {
  readonly ok: boolean;
  readonly reason?: string;
  readonly note?: string;
}

/** Writes `bytes` over `target` and confirms them, returning an I/O failure as `revert` does. */
function writeConfirmed(target: string, bytes: Buffer, from: string): Reverted {
  try {
    writeFileAtomic(target, bytes);
    if (!readFileSync(target).equals(bytes)) {
      return { ok: false, reason: `${target} did not match ${from} after restoring` };
    }
    return { ok: true };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { ok: false, reason: `could not write ${target} from ${from}: ${detail}` };
  }
}

/**
 * The webview bundle back to the extension's bytes: the backup, less Rigline's loader if it
 * recorded that too, or with no backup the live bytes less the loader (D111). A backup that carried
 * the loader is corrected with the bundle, so `status` agrees afterwards.
 */
function restoreWebview(state: Injection): Reverted {
  try {
    return restoreWebviewBytes(state);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { ok: false, reason: `could not restore ${state.bundle}: ${detail}` };
  }
}

function restoreWebviewBytes(state: Injection): Reverted {
  if (state.backupExists) {
    const stored = readFileSync(state.backup);
    const live = readFileSync(state.bundle);
    const pristine = withoutLoader(live) ?? live;
    if (isStrictPrefix(withoutLoader(stored) ?? stored, pristine)) {
      // A backup cut short while being written, which the live bytes hold whole (D114).
      const bundle = writeConfirmed(state.bundle, pristine, "its own bytes less Rigline's loader");
      if (!bundle.ok) return bundle;
      const backup = writeConfirmed(state.backup, pristine, state.bundle);
      return backup.ok
        ? {
            ok: true,
            note: "its backup was cut short, so the bundle less Rigline's lines was kept",
          }
        : backup;
    }
    const original = withoutLoader(stored);
    if (original === null) return revert(state.bundle, state.backup);
    const backup = writeConfirmed(state.backup, original, "its own bytes less Rigline's loader");
    if (!backup.ok) return backup;
    return revert(state.bundle, state.backup);
  }
  const live = readFileSync(state.bundle);
  const original = withoutLoader(live);
  if (original !== null) {
    const written = writeConfirmed(state.bundle, original, "its own bytes less Rigline's loader");
    return written.ok
      ? { ok: true, note: "no backup, so Rigline's two lines were taken out" }
      : written;
  }
  if (!live.includes(MARKER) && !importsPayload(live)) {
    return { ok: true, note: "nothing of Rigline's was in it" };
  }
  return {
    ok: false,
    reason: `no backup at ${state.backup}, and Rigline's lines in it are not the ones this engine writes`,
  };
}

/**
 * Restores one extension directory to the bytes it shipped with. The webview and host bundles are
 * recovered independently — a missing webview backup must not strand a host bundle that still has
 * one, and vice versa — and `restored` reports the webview side, since that is the one whose
 * absence blanks the panel.
 *
 * The host side is attempted only when it has a backup, because no backup is the ordinary state:
 * one is written the moment a patch first lands, so its absence already says nothing patched
 * `extension.js`. Attempting it regardless and discarding the answer, which is what this did, made
 * the one case that matters unreportable — a backup that is there and could not be written back, so
 * the extension host keeps running a substitution after a command that said it had been undone.
 */
export function restore(ext: string): RestoreResult {
  const state = inspect(ext);
  const webview = restoreWebview(state);
  const host = state.hostBackupExists
    ? revert(state.host, state.hostBackup)
    : { ok: true as const };
  // Removing a payload the bundle still loads is what turns a failed revert into a blank panel.
  let note = webview.note;
  if (!stillImported(state.bundle)) {
    try {
      rmSync(state.payloadDir, { recursive: true, force: true });
    } catch (error) {
      const left = `${state.payloadDir} is left, unreferenced: ${(error as Error).message}`;
      note = note === undefined ? left : `${note}; ${left}`;
    }
  }
  return {
    ext,
    restored: webview.ok,
    ...(webview.ok ? {} : { reason: webview.reason }),
    ...(note === undefined ? {} : { note }),
    ...(host.ok ? {} : { hostReason: host.reason }),
  };
}

/** Whether anything Rigline writes is in `ext`: its payload, or a backup of either bundle. */
function holdsRigline(ext: string): boolean {
  return [join("webview", DIRNAME), WEBVIEW_BACKUP, HOST_BACKUP].some((path) =>
    existsSync(join(ext, path)),
  );
}

/**
 * Restores every extension directory given, never stopping at the first failure: discovery orders
 * these oldest first, and the version most likely still open in a window is usually the one that
 * lost its backup, so aborting early would strand exactly the one most worth recovering. A
 * directory that is not an extension, such as one VS Code did not finish deleting, is one of those
 * failures (D104).
 */
export function restoreAll(exts: readonly string[]): RestoreResult[] {
  return exts.map((ext) => {
    try {
      return restore(ext);
    } catch (error) {
      if (error instanceof DamagedExtensionError) {
        return holdsRigline(ext)
          ? { ext, restored: false, reason: error.problem }
          : {
              ext,
              restored: true,
              skipped: true,
              note: `${error.problem}; nothing of Rigline's is in it`,
            };
      }
      if (!(error instanceof UserError) && !isFilesystemError(error)) throw error;
      return { ext, restored: false, reason: (error as Error).message };
    }
  });
}

/**
 * Removes every leftover, which holds only Rigline's own files, and returns those it removed (D113).
 * Call it under the injection lock.
 */
export function clearLeftovers(extensionsDir?: string): string[] {
  const cleared: string[] = [];
  for (const dir of leftoverExtensions(extensionsDir)) {
    try {
      rmSync(dir, { recursive: true, force: true });
      cleared.push(dir);
    } catch {
      // A file a window still holds open; the listing passes over it, and the next run tries again.
    }
  }
  return cleared;
}
