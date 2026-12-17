/**
 * Building the payload a real injector would leave beside the bundle (docs/host.md, "What the
 * injector leaves on disk"): pre.js and post.js from the host build, generated.js harvested fresh
 * from the corpus, and a registry baking whichever fixture plugins one test wants active.
 */
import { copyFileSync, cpSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  bundledDir,
  generate,
  harvestAll,
  harvestReact,
  missingAnchorReason,
  resolveRuntimeImports,
} from "@rigline/core";
import {
  type AnchorName,
  type BakedPreset,
  type EditorSettings,
  type Elements,
  EMPTY_USES,
  type Layout,
  type ModelSettings,
  type SaveRecord,
  SURFACES,
  type Surface,
  type Uses,
} from "@rigline/plugin-api/internal";
import { corpusBundles } from "../../core/test/corpus.ts";

/** The two files the host builds to, which are the two this copies. */
const PAYLOAD_FILES = ["pre.js", "post.js"] as const;

export interface FixturePlugin {
  readonly name: string;
  /** Whether the person added it, as `install` would bake it (D153). Bundled when absent. */
  readonly added?: boolean;
  /** An ES module source string: no build step, since none of these need one. */
  readonly source: string;
  /** The manifest fields the registry needs; `uses` keys not given default to their empty value. */
  readonly manifest: {
    readonly surfaces?: readonly Surface[];
    readonly uses?: Partial<Uses>;
    readonly elements?: Elements;
  };
}

/**
 * Identifiers to delete from the harvested tables before writing them, so a test can stand an
 * extension update up in front of the real bundle. The bundle itself is untouched — what changes is
 * only what the loader believes about it, which is precisely the state a plugin meets on the
 * morning after an update it has not caught up with.
 */
export interface RemovedIdentifiers {
  readonly anchors?: readonly string[];
  readonly modules?: readonly string[];
  readonly messages?: readonly string[];
  /** Literals the React layer asserts, reported missing exactly as its harvest would report them. */
  readonly react?: readonly string[];
}

export interface PreparePayloadOptions {
  readonly version: string;
  readonly plugins: readonly FixturePlugin[];
  readonly remove?: RemovedIdentifiers;
  /** The person's layout, as `install` would bake it from `config.yaml`. */
  readonly layout?: Layout;
  /** What the panel's Save goes through, as `install` would bake it (D93). */
  readonly save?: SaveRecord | null;
  /** The presets the editor lists, as `install` would bake them (D133). */
  readonly presets?: readonly BakedPreset[];
  readonly presetsOmitted?: number;
  /** Per-plugin settings by plugin name, as `install` would bake them (D138). */
  readonly settings?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  /** Rigline's own model settings, as `install` would bake them (D139). */
  readonly model?: ModelSettings;
  /** Rigline's own editor settings, as `install` would bake them (D150). */
  readonly editor?: EditorSettings;
  /** The channel the panels tell each other about a save on, as `install` would bake it (D141). */
  readonly broadcast?: string | null;
  /** Selectors written over the resolved ones, as a refinement in `anchors.json` would be. */
  readonly selectors?: Readonly<Record<string, string>>;
}

/** Write pre.js, post.js, runtime/, generated.js, registry.js and plugins/<name>/index.js into `dir`. */
export function preparePayload(dir: string, options: PreparePayloadOptions): void {
  // From `dist/bundled`, which is what a user's install carries, so this tier drives the bytes
  // they get rather than a second source of truth. `bundledDir` also carries the staleness chain
  // that used to live here: without it, a change to the host with no rebuild gives either a green
  // run against the previous payload — the worse outcome, since it reports a property of code that
  // is not running — or a failure debugged in source that was never loaded.
  const bundled = bundledDir();
  mkdirSync(dir, { recursive: true });
  for (const file of PAYLOAD_FILES) {
    copyFileSync(join(bundled, file), join(dir, file));
  }
  cpSync(join(bundled, "runtime"), join(dir, "runtime"), { recursive: true });

  const bundles = corpusBundles(options.version);
  const generated = generate(harvestAll(bundles));
  writeFileSync(
    join(dir, "generated.js"),
    withoutIdentifiers(generated.runtime, bundles.webview, options.remove, options.selectors),
  );

  const plugins = options.plugins.map((plugin) => ({
    name: plugin.name,
    entry: `./plugins/${plugin.name}/index.js`,
    surfaces: plugin.manifest.surfaces ?? SURFACES,
    // `optional` defaults key by key too, as a validated manifest's does.
    uses: {
      ...EMPTY_USES,
      ...plugin.manifest.uses,
      optional: { ...EMPTY_USES.optional, ...plugin.manifest.uses?.optional },
    },
    elements: plugin.manifest.elements ?? {},
    patchRefusal: null,
    added: plugin.added ?? false,
  }));
  const registrySource = `// Written by @rigline/harness's preparePayload for one test run. Do not edit.
export const plugins = ${JSON.stringify(plugins, null, 2)};
export const patches = [];
export const layout = ${JSON.stringify(options.layout ?? {})};
export const save = ${JSON.stringify(options.save ?? null)};
export const presets = ${JSON.stringify(options.presets ?? [])};
export const presetsOmitted = ${JSON.stringify(options.presetsOmitted ?? 0)};
export const settings = ${JSON.stringify(options.settings ?? {})};
export const model = ${JSON.stringify(options.model ?? null)};
export const editor = ${JSON.stringify(options.editor ?? null)};
export const broadcast = ${JSON.stringify(options.broadcast ?? null)};
export const overridden = ${JSON.stringify(Object.keys(options.selectors ?? {}))};
`;
  writeFileSync(join(dir, "registry.js"), registrySource, "utf8");

  for (const plugin of options.plugins) {
    const pluginDir = join(dir, "plugins", plugin.name);
    mkdirSync(pluginDir, { recursive: true });
    // What `install` does to an entry as it copies it, so a fixture may import `react` bare.
    const { source } = resolveRuntimeImports(plugin.source, `plugins/${plugin.name}/index.js`);
    writeFileSync(join(pluginDir, "index.js"), source, "utf8");
  }
}

/**
 * `runtime` with the named identifiers gone. Rewritten as data rather than regenerated, because the
 * point is a table that disagrees with the bundle beside it, which no harvest would ever produce.
 */
function withoutIdentifiers(
  runtime: string,
  webview: string,
  remove: RemovedIdentifiers = {},
  selectors: Readonly<Record<string, string>> = {},
): string {
  const prefix = runtime.slice(0, runtime.indexOf("{"));
  const tables = JSON.parse(runtime.slice(runtime.indexOf("{"), runtime.lastIndexOf("}") + 1)) as {
    anchors: Record<string, string | null>;
    anchorSelectors: Record<string, string | null>;
    unresolvedAnchors: Record<string, string>;
    moduleClasses: Record<string, unknown>;
    messageTypes: string[];
    react: unknown;
  };
  if (remove.react) {
    tables.react = harvestReact(
      remove.react.reduce((js, text) => js.replaceAll(text, ""), webview),
    );
  }
  for (const anchor of remove.anchors ?? []) {
    // All three, because an anchor that resolved to a class and still to a selector is a state no
    // harvest produces: `watch` would go on finding the element the test says has gone.
    tables.anchors[anchor] = null;
    tables.anchorSelectors[anchor] = null;
    tables.unresolvedAnchors[anchor] = missingAnchorReason(anchor as AnchorName);
  }
  Object.assign(tables.anchorSelectors, selectors);
  for (const module of remove.modules ?? []) delete tables.moduleClasses[module];
  const gone = new Set(remove.messages ?? []);
  tables.messageTypes = tables.messageTypes.filter((type) => !gone.has(type));
  return `${prefix}${JSON.stringify(tables)};
`;
}
