import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  DEFAULT_EDITOR_SETTINGS,
  EMPTY_USES,
  type IdentifierTables,
  NO_MODEL_SETTINGS,
} from "@rigline/plugin-api/internal";
import { afterEach, describe, expect, it } from "vitest";
import { corpusBundles, missing } from "../../test/corpus.ts";
import { generate } from "../codegen/generate.ts";
import { UserError } from "../errors.ts";
import { harvestAll } from "../layers/index.ts";
import type { DiscoveredPlugin } from "./discover.ts";
import {
  bakedSettings,
  bakeRegistry,
  capabilityUseNotes,
  capabilityUseProblems,
  declaredPatches,
  discoverPlugins,
  enabledPlugins,
  handWrittenClasses,
  handWrittenClassNotes,
  isPluginOutput,
  MAX_SETTINGS_SECTION,
  readManifest,
} from "./discover.ts";
import type { BakedPresets } from "./preset.ts";

const dirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "rigline-plugins-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** Writes a minimal, valid plugin directory: rigline.json plus its entry file. */
function writePlugin(
  root: string,
  name: string,
  overrides: Record<string, unknown> = {},
  entrySource = "export default { setup() {} };",
): string {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  const manifest = {
    api: 1,
    name,
    entry: "index.js",
    ...overrides,
  };
  writeFileSync(join(dir, "rigline.json"), JSON.stringify(manifest));
  const entryPath = join(dir, manifest.entry ?? "index.js");
  mkdirSync(dirname(entryPath), { recursive: true });
  writeFileSync(entryPath, entrySource);
  return dir;
}

describe("readManifest", () => {
  it("reads a well-formed manifest", () => {
    const root = tempDir();
    const dir = writePlugin(root, "sample");
    const manifest = readManifest(dir);
    expect(manifest.name).toBe("sample");
    expect(manifest.entry).toBe("index.js");
    expect(manifest.uses).toEqual(EMPTY_USES);
  });

  it("throws when the directory has no rigline.json", () => {
    const root = tempDir();
    mkdirSync(join(root, "bare"));
    expect(() => readManifest(join(root, "bare"))).toThrow(/no rigline\.json/);
  });

  it("throws UserError on malformed JSON", () => {
    const root = tempDir();
    const dir = join(root, "broken");
    mkdirSync(dir);
    writeFileSync(join(dir, "rigline.json"), "{not json");
    expect(() => readManifest(dir)).toThrow(UserError);
  });

  it("throws listing every shape problem, including a name that does not match its directory", () => {
    const root = tempDir();
    const dir = writePlugin(root, "sample", { name: "other-name" });
    expect(() => readManifest(dir)).toThrow(/must match its directory name|"name" is/);
  });

  it("throws when the entry file does not exist", () => {
    const root = tempDir();
    const dir = join(root, "sample");
    mkdirSync(dir);
    writeFileSync(
      join(dir, "rigline.json"),
      JSON.stringify({ api: 1, name: "sample", entry: "dist/index.js" }),
    );
    expect(() => readManifest(dir)).toThrow(/does not exist/);
  });

  it("refuses an entry the plugin's copy would leave out, and takes one written with ./", () => {
    const root = tempDir();
    const dir = join(root, "sample");
    for (const entry of [".out/index.js", "node_modules/x/index.js", "dist/index.test.js"]) {
      mkdirSync(join(dir, entry, ".."), { recursive: true });
      writeFileSync(join(dir, entry), "export default 1;");
      writeFileSync(join(dir, "rigline.json"), JSON.stringify({ api: 1, name: "sample", entry }));
      expect(() => readManifest(dir)).toThrow(/which a plugin's copy leaves out/);
    }
    mkdirSync(join(dir, "dist"), { recursive: true });
    writeFileSync(join(dir, "dist", "index.js"), "export default 1;");
    writeFileSync(
      join(dir, "rigline.json"),
      JSON.stringify({ api: 1, name: "sample", entry: "./dist/index.js" }),
    );
    expect(readManifest(dir).entry).toBe("./dist/index.js");
  });
});

describe("discoverPlugins", () => {
  it("finds every subdirectory with a manifest, sorted by name, ignoring stray files", () => {
    const root = tempDir();
    writePlugin(root, "zeta");
    writePlugin(root, "alpha");
    writeFileSync(join(root, "README.md"), "not a plugin");
    mkdirSync(join(root, "empty"));

    const found = discoverPlugins([root]);
    expect(found.map((p) => p.name)).toEqual(["alpha", "zeta"]);
  });

  it("returns nothing for a root that does not exist", () => {
    expect(discoverPlugins([join(tempDir(), "nope")])).toEqual([]);
  });

  it("takes roots in the order given", () => {
    const rootA = tempDir();
    const rootB = tempDir();
    writePlugin(rootA, "from-a");
    writePlugin(rootB, "from-b");

    expect(discoverPlugins([rootA, rootB]).map((p) => p.name)).toEqual(["from-a", "from-b"]);
    expect(discoverPlugins([rootB, rootA]).map((p) => p.name)).toEqual(["from-b", "from-a"]);
  });

  it("moves names in `last` to the end, in the order given, regardless of discovery order", () => {
    const root = tempDir();
    writePlugin(root, "probe");
    writePlugin(root, "alpha");
    writePlugin(root, "beta");

    const found = discoverPlugins([root], { last: ["probe"] });
    expect(found.map((p) => p.name)).toEqual(["alpha", "beta", "probe"]);
  });

  it("keeps the first of a name and reports the one it shadowed", () => {
    // Two of a name baked two registry entries and loaded the plugin twice (D56). First root wins,
    // because the root order is the caller's and is already load order.
    const first = tempDir();
    const second = tempDir();
    writePlugin(first, "clock");
    writePlugin(second, "clock");
    writePlugin(second, "other");
    const lines: string[] = [];

    const found = discoverPlugins([first, second], { log: (line) => lines.push(line) });

    expect(found.map((p) => p.dir)).toEqual([join(first, "clock"), join(second, "other")]);
    expect(lines).toEqual([
      `${join(second, "clock")} is shadowed by ${join(first, "clock")}: a plugin called "clock" is already discovered`,
    ]);
  });

  it("records a shadowed bundled plugin on the winner and says nothing (D71)", () => {
    // Every install from this checkout finds all four first-party plugins twice, so a line per
    // collision would be four lines of noise per extension version describing the design working.
    const checkout = tempDir();
    const bundled = tempDir();
    writePlugin(checkout, "session-id");
    writePlugin(bundled, "session-id");
    writePlugin(bundled, "probe");
    const lines: string[] = [];

    const found = discoverPlugins([checkout, bundled], {
      bundledRoot: bundled,
      log: (line) => lines.push(line),
    });

    expect(lines).toEqual([]);
    expect(found.map((p) => p.dir)).toEqual([join(checkout, "session-id"), join(bundled, "probe")]);
    expect(found.map((p) => p.overridesBundled)).toEqual([true, false]);
  });

  it("refuses a plugin whose manifest does not hold, by name, and finds the rest (P3)", () => {
    const root = tempDir();
    writePlugin(root, "alpha");
    writePlugin(root, "newer", { settings: {} });
    writePlugin(root, "zeta");
    const refused: string[] = [];

    const found = discoverPlugins([root], { refuse: (line) => refused.push(line) });

    expect(found.map((p) => p.name)).toEqual(["alpha", "zeta"]);
    expect(refused).toEqual([
      `"newer" is not loaded: ${join(root, "newer", "rigline.json")} does not hold: "settings" is not a key this version of Rigline knows; fix it if it is a typo, or run \`rigline update\` if the plugin was written for a later Rigline`,
    ]);
  });

  it("keeps a refused plugin's name, so the bundled copy does not stand in for it", () => {
    const mine = tempDir();
    const bundled = tempDir();
    writePlugin(mine, "session-id", { entry: "missing.js" });
    writeFileSync(join(mine, "session-id", "rigline.json"), "{not json");
    writePlugin(bundled, "session-id");
    const refused: string[] = [];

    const found = discoverPlugins([mine, bundled], {
      bundledRoot: bundled,
      refuse: (line) => refused.push(line),
    });

    expect(found).toEqual([]);
    expect(refused).toHaveLength(1);
    expect(refused[0]).toMatch(/^"session-id" is not loaded: .*is not valid JSON/);
  });

  it("still reports a collision between two roots neither of which is the bundled one", () => {
    const first = tempDir();
    const second = tempDir();
    const bundled = tempDir();
    writePlugin(first, "clock");
    writePlugin(second, "clock");
    const lines: string[] = [];

    discoverPlugins([first, second, bundled], { bundledRoot: bundled, log: (l) => lines.push(l) });
    expect(lines).toHaveLength(1);
  });
});

describe("bakedSettings", () => {
  const config = (settings: Record<string, Record<string, unknown>>) => ({
    path: "config.yaml",
    disabled: [],
    layout: {},
    settings,
    model: NO_MODEL_SETTINGS,
    editor: DEFAULT_EDITOR_SETTINGS,
    unknownKeys: [],
  });

  it("bakes an enabled plugin's section and skips an absent one in silence", () => {
    const root = tempDir();
    writePlugin(root, "alpha");
    const enabled = discoverPlugins([root]);

    const baked = bakedSettings(
      config({ alpha: { favourites: ["opus"] }, gone: { kept: true } }),
      enabled,
    );
    expect(baked.settings).toEqual({ alpha: { favourites: ["opus"] } });
    expect(baked.notes).toEqual([]);
  });

  it("drops a section over the size bound, and says so by name", () => {
    const root = tempDir();
    writePlugin(root, "alpha");
    const enabled = discoverPlugins([root]);

    const baked = bakedSettings(
      config({ alpha: { big: "x".repeat(MAX_SETTINGS_SECTION) } }),
      enabled,
    );
    expect(baked.settings).toEqual({});
    expect(baked.notes).toHaveLength(1);
    expect(baked.notes[0]).toContain('"settings.alpha"');
    expect(baked.notes[0]).toContain("loads without its settings");
  });
});

describe("enabledPlugins", () => {
  it("preserves discovery order, filtering out disabled names", () => {
    const root = tempDir();
    writePlugin(root, "alpha");
    writePlugin(root, "beta");
    writePlugin(root, "gamma");
    const discovered = discoverPlugins([root]);

    const enabled = enabledPlugins(discovered, {
      path: "config.yaml",
      disabled: ["beta"],
      layout: {},
      settings: {},
      model: NO_MODEL_SETTINGS,
      editor: DEFAULT_EDITOR_SETTINGS,
      unknownKeys: [],
    });
    expect(enabled.map((p) => p.name)).toEqual(["alpha", "gamma"]);
  });

  it("warns through the log callback when a disabled name was never discovered", () => {
    const root = tempDir();
    writePlugin(root, "alpha");
    const discovered = discoverPlugins([root]);
    const lines: string[] = [];

    const path = join(tempDir(), "config.yaml");
    enabledPlugins(
      discovered,
      {
        path,
        disabled: ["ghost"],
        layout: {},
        settings: {},
        model: NO_MODEL_SETTINGS,
        editor: DEFAULT_EDITOR_SETTINGS,
        unknownKeys: [],
      },
      (line) => lines.push(line),
    );

    // Names the file a person has to open, not the shape of its name: a message that says
    // "config.yaml" leaves them looking for which one.
    expect(lines).toEqual([
      `${path} disables "ghost", which was not found among the discovered plugins`,
    ]);
  });
});

describe("declaredPatches", () => {
  it("flattens every enabled plugin's patches, naming the plugin that declared each", () => {
    const root = tempDir();
    writePlugin(root, "a", {
      patches: [{ find: "X", replace: "Y", why: "reason" }],
    });
    writePlugin(root, "b");
    const enabled = discoverPlugins([root]);

    expect(declaredPatches(enabled)).toEqual([
      { plugin: "a", patch: { find: "X", replace: "Y", why: "reason" } },
    ]);
  });
});

describe("bakeRegistry", () => {
  it("renders a valid, importable ES module for zero plugins", async () => {
    const source = bakeRegistry([], []);
    expect(source).toMatch(/export const plugins = \[\s*\];/);
    const path = join(tempDir(), "registry.mjs");
    writeFileSync(path, source);
    const mod = (await import(pathToFileURL(path).href)) as {
      plugins: unknown[];
      patches: unknown[];
      layout: unknown;
      save: unknown;
    };
    expect(mod.plugins).toEqual([]);
    expect(mod.patches).toEqual([]);
    expect(mod.layout).toEqual({});
    expect(mod.save).toBeNull();
  });

  it("carries what the panel's Save needs (D93)", async () => {
    const save = { token: "ABCDEFGHIJKLMNOPQRSTUV", scheme: "vscode" };
    const path = join(tempDir(), "registry.mjs");
    writeFileSync(path, bakeRegistry([], [], {}, save));
    const mod = (await import(pathToFileURL(path).href)) as { save: object };
    expect(mod.save).toEqual(save);
  });

  it("carries the presets the panel lists, and how many a bound left out (D133)", async () => {
    // Annotated, so the two entries are checked against the shape rather than inferred into a
    // union in which an empty layout widens to `{ rigRow?: undefined }`.
    const presets: BakedPresets = {
      presets: [
        {
          name: "two-rows",
          origin: "shipped",
          description: "Two rows.",
          problem: null,
          layout: { rigRow: ["a/x"] },
        },
        {
          name: "broken",
          origin: "yours",
          description: null,
          problem: 'has no "layout"',
          layout: {},
        },
      ],
      omitted: 3,
    };
    const path = join(tempDir(), "registry.mjs");
    writeFileSync(path, bakeRegistry([], [], {}, null, presets));
    const mod = (await import(pathToFileURL(path).href)) as {
      presets: unknown;
      presetsOmitted: unknown;
    };
    expect(mod.presets).toEqual(presets.presets);
    expect(mod.presetsOmitted).toBe(3);
  });

  it("bakes no preset when the caller passes none, for a payload with no user state", async () => {
    const path = join(tempDir(), "registry.mjs");
    writeFileSync(path, bakeRegistry([], []));
    const mod = (await import(pathToFileURL(path).href)) as {
      presets: unknown;
      presetsOmitted: unknown;
    };
    expect(mod.presets).toEqual([]);
    expect(mod.presetsOmitted).toBe(0);
  });

  it("carries Rigline's own settings, at their defaults when there are none", async () => {
    const model = {
      requireChoice: "always",
      default: { model: "opus", effort: "high" },
    } as const;
    const editor = { attach: "always" } as const;
    const path = join(tempDir(), "registry.mjs");
    writeFileSync(path, bakeRegistry([], [], {}, null, undefined, {}, { model, editor }));
    const mod = (await import(pathToFileURL(path).href)) as { model: object; editor: object };
    expect(mod.model).toEqual(model);
    expect(mod.editor).toEqual(editor);

    const bare = join(tempDir(), "registry.mjs");
    writeFileSync(bare, bakeRegistry([], []));
    const off = (await import(pathToFileURL(bare).href)) as { model: object; editor: object };
    expect(off.model).toEqual({ requireChoice: "off", default: null });
    expect(off.editor).toEqual({ attach: "ask" });
  });

  it("carries the layout in the order the file wrote its places (D92)", async () => {
    const layout = { rigRow: ["a/x"], off: ["b/y"], "before footerSpacer": ["a/z"] };
    const path = join(tempDir(), "registry.mjs");
    writeFileSync(path, bakeRegistry([], [], layout));
    const mod = (await import(pathToFileURL(path).href)) as { layout: object };
    expect(Object.keys(mod.layout)).toEqual(["rigRow", "off", "before footerSpacer"]);
    expect(mod.layout).toEqual(layout);
  });

  it("rewrites each entry's path relative to the plugins directory and carries surfaces and uses", () => {
    const root = tempDir();
    writePlugin(root, "sample", { entry: "dist/index.js", surfaces: ["sidebar"] });
    const enabled = discoverPlugins([root]);

    const source = bakeRegistry(enabled, []);
    expect(source).toContain('"entry":"./plugins/sample/dist/index.js"');
    expect(source).toContain('"surfaces":["sidebar"]');
    expect(source).toContain('"patchRefusal":null');
  });

  it("excludes disabled plugins from the rendered source once enabledPlugins has filtered them", () => {
    const root = tempDir();
    writePlugin(root, "alpha");
    writePlugin(root, "beta");
    const discovered = discoverPlugins([root]);
    const enabled = enabledPlugins(discovered, {
      path: "config.yaml",
      disabled: ["beta"],
      layout: {},
      settings: {},
      model: NO_MODEL_SETTINGS,
      editor: DEFAULT_EDITOR_SETTINGS,
      unknownKeys: [],
    });

    const source = bakeRegistry(enabled, []);
    expect(source).toContain('"name":"alpha"');
    expect(source).not.toContain('"name":"beta"');
  });

  it("says which plugins the person added, and which anchors their file names (D153)", () => {
    const [home, bundled] = [tempDir(), tempDir()];
    writePlugin(home, "mine");
    writePlugin(bundled, "ours");
    const source = bakeRegistry(
      discoverPlugins([home, bundled]),
      [],
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { addedRoot: home, overridden: ["composer"] },
    );
    expect(source).toMatch(/"name":"mine".*"added":true/);
    expect(source).toMatch(/"name":"ours".*"added":false/);
    expect(source).toContain('export const overridden = ["composer"];');
  });

  it("records a patch refusal for a plugin whose required patch failed", () => {
    const root = tempDir();
    writePlugin(root, "sample");
    const enabled = discoverPlugins([root]);

    const source = bakeRegistry(enabled, [
      { plugin: "sample", why: "why", required: true, applied: false, reason: "anchor gone" },
    ]);
    expect(source).toContain('"patchRefusal":"required host patch did not apply: anchor gone"');
  });
});

describe("isPluginOutput", () => {
  it("keeps ordinary shipped files", () => {
    expect(isPluginOutput("index.js")).toBe(true);
    expect(isPluginOutput("dist/index.js")).toBe(true);
  });

  it("excludes test files", () => {
    expect(isPluginOutput("index.test.js")).toBe(false);
    expect(isPluginOutput("src/index.test.ts")).toBe(false);
  });

  it("excludes node_modules and dotfiles or dot-directories at any depth", () => {
    expect(isPluginOutput("node_modules/dep/index.js")).toBe(false);
    expect(isPluginOutput(".git/HEAD")).toBe(false);
    expect(isPluginOutput("src/.cache/x.js")).toBe(false);
  });
});

describe("capabilityUseNotes and capabilityUseProblems", () => {
  function plugin(name: string, uses: Record<string, unknown>, source: string): DiscoveredPlugin {
    const root = tempDir();
    const dir = join(root, name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "index.js"), source);
    // A capability call appearing only in a test file beside the plugin must not count: it is
    // never shipped, so drift found there cannot exist.
    writeFileSync(join(dir, "index.test.js"), "ctx.onToolUse(() => {}); ctx.decorateTranscript();");
    return {
      name,
      dir,
      root,
      overridesBundled: false,
      manifest: {
        api: 1,
        name,
        description: null,
        entry: "index.js",
        surfaces: ["editor", "sidebar", "sessionList"],
        uses: { ...EMPTY_USES, ...uses },
        elements: {},
        patches: [],
      },
    };
  }

  it("is quiet when the manifest and the shipped source agree", () => {
    const p = plugin("agrees", { session: true }, "ctx.onSessionId(() => {});");
    expect(capabilityUseNotes([p])).toEqual([]);
    expect(capabilityUseProblems([p])).toEqual([]);
  });

  it("makes a capability used but not declared a problem, since it will disable the plugin", () => {
    const p = plugin("undeclared", {}, "ctx.onToolUse(() => {});");
    expect(capabilityUseProblems([p])).toEqual([
      'undeclared: calls onToolUse/onToolResult() without declaring "tools": it will throw and disable the plugin',
    ]);
    expect(capabilityUseNotes([p])).toEqual([]);
  });

  it("makes a capability declared but never used a note, which costs nothing yet", () => {
    const p = plugin("unused", { session: true }, "// no calls in here");
    expect(capabilityUseNotes([p])).toEqual([
      'unused: declares "session" but never calls onSessionId()',
    ]);
    expect(capabilityUseProblems([p])).toEqual([]);
  });
});

describe("handWrittenClasses", () => {
  const tables: IdentifierTables = {
    version: "test",
    moduleClasses: {
      gGYT1w: { modelPill: "modelPill_gGYT1w", spacer: "spacer_gGYT1w" },
      "07S1Yg": { message: "message_07S1Yg" },
    },
    messageTypes: [],
    inboundResponses: [],
    outboundFields: {},
    partialFieldTypes: [],
    anchors: { transcriptRow: "message_07S1Yg", footerSpacer: "spacer_gGYT1w" },
    anchorSelectors: {},
    unresolvedAnchors: {},
    react: { hook: "__REACT_DEVTOOLS_GLOBAL_HOOK__", version: null, missing: [] },
    panelSession: { missing: [] },
  };

  it("finds a class of this version's table, once, wherever it is written", () => {
    const source =
      'el.className = "modelPill_gGYT1w"; css`.modelPill_gGYT1w > b {}`; x.add("modelPill_gGYT1w");';
    expect(handWrittenClasses(source, tables)).toEqual([
      { cls: "modelPill_gGYT1w", module: "gGYT1w", local: "modelPill" },
    ]);
  });

  it("finds a local the module no longer has, which is a class from an older extension", () => {
    expect(handWrittenClasses(".oldPill_gGYT1w { color: red }", tables)).toEqual([
      { cls: "oldPill_gGYT1w", module: "gGYT1w", local: null },
    ]);
  });

  it("passes a hash no module has, since it cannot be told from a plugin's own class", () => {
    expect(handWrittenClasses(".clock_header .mine_abcdef {}", tables)).toEqual([]);
  });

  it("passes a class built from ctx at runtime, which is the sanctioned route", () => {
    const source = `ctx.style(\`.\${ctx.anchor("transcriptRow")}:has(> .rigline-tm-lead) {}\`);`;
    expect(handWrittenClasses(source, tables)).toEqual([]);
  });

  describe("as a note per plugin", () => {
    function plugin(files: Record<string, string>): DiscoveredPlugin {
      const root = tempDir();
      const dir = join(root, "styled");
      for (const [path, text] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), text);
      }
      return {
        name: "styled",
        dir,
        root,
        overridesBundled: false,
        manifest: {
          api: 1,
          name: "styled",
          description: null,
          entry: "index.js",
          surfaces: ["editor", "sidebar", "sessionList"],
          uses: EMPTY_USES,
          elements: {},
          patches: [],
        },
      };
    }

    it("reads a stylesheet the plugin ships, and says to reach an anchor's class by the anchor", () => {
      const p = plugin({ "index.js": "export default {};", "theme/row.css": ".message_07S1Yg {}" });
      expect(handWrittenClassNotes([p], tables)).toEqual([
        'styled: writes the extension\'s class message_07S1Yg by hand, which changes when Claude Code rebuilds module 07S1Yg; reach it through ctx.anchor("transcriptRow"), declared under uses.anchors',
      ]);
    });

    it("says to reach any other class through ctx.cls, and names a stale one", () => {
      const p = plugin({ "index.js": '"modelPill_gGYT1w"; "oldPill_gGYT1w";' });
      expect(handWrittenClassNotes([p], tables)).toEqual([
        'styled: writes the extension\'s class modelPill_gGYT1w by hand, which changes when Claude Code rebuilds module gGYT1w; reach it through ctx.cls("gGYT1w", "modelPill"), declared under uses.classes',
        "styled: writes oldPill_gGYT1w by hand, in module gGYT1w's naming, and this version has no such class, so whatever it styles or finds is gone",
      ]);
    });

    it("ignores what the plugin does not ship", () => {
      const p = plugin({
        "index.js": "export default {};",
        "index.test.js": '"modelPill_gGYT1w"',
        "src/index.ts": '"modelPill_gGYT1w"',
      });
      expect(handWrittenClassNotes([p], tables)).toEqual([]);
    });
  });

  it.skipIf(missing("2.1.282"))("finds nothing in the first-party plugins' own source", () => {
    const real = generate(harvestAll(corpusBundles("2.1.282"))).tables;
    const plugins = fileURLToPath(new URL("../../../../plugins", import.meta.url));
    for (const name of readdirSync(plugins)) {
      const src = join(plugins, name, "src");
      const source = readdirSync(src)
        .filter((file) => /\.tsx?$/.test(file) && !file.includes(".test."))
        .map((file) => readFileSync(join(src, file), "utf8"))
        .join("\n");
      expect(handWrittenClasses(source, real), name).toEqual([]);
    }
  });
});
