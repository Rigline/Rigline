/**
 * The update flow, against disposable extension directories only (D39). A failing assertion
 * mid-test must never be able to leave a real install half-patched.
 *
 * The simulated update these tests rest on is the phase 3 acceptance case: a copy of an extension
 * directory with one identifier removed. Removing it from the *bundle* rather than from the tables
 * is what makes it a real rehearsal — the harvest genuinely does not find the class, exactly as it
 * would not after an upstream rename.
 */
import { spawn } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ANCHORS } from "@rigline/plugin-api/internal";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { harvestableHostReplies, harvestableWebview, writePayload } from "../../test/fixtures.ts";
import { generate } from "../codegen/generate.ts";
import { readBundles, sleepSync } from "../extension/bundles.ts";
import { restoredAt } from "../inject/restored.ts";
import { harvestAll } from "../layers/index.ts";
import { RIGLINE_HOME_VARIABLE } from "../paths.ts";
import { readBaseline, readGeneratedScan, writeBaseline } from "./baseline.ts";
import { check, flowExit, formatFlow, type UpdateOptions, update as updateFlow } from "./flow.ts";

/**
 * `update` without the stability sample's quarter of a second. Every fixture here is written by
 * the line above the call, so there is no write in flight for it to catch.
 */
const update = (options: UpdateOptions) =>
  updateFlow({ wholeness: { sleep: () => {} }, ...options });

const dirs: string[] = [];

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

/**
 * Every path the flow defaults to points into a temporary home, so a run on a machine that has a
 * real `~/.rigline/anchors.json` resolves anchors against that file rather than the fixture's. Same
 * rule as D39, one directory over: what is under test is never what is installed.
 */
let home = "";
beforeEach(() => {
  home = tempDir("rigline-home-env-");
  process.env[RIGLINE_HOME_VARIABLE] = home;
});

afterEach(() => {
  delete process.env[RIGLINE_HOME_VARIABLE];
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** `~/.rigline/anchors.json` with these contents, for the temporary home of this test. */
function anchorsFile(contents: unknown): string {
  const path = join(home, "anchors.json");
  writeFileSync(path, typeof contents === "string" ? contents : JSON.stringify(contents));
  return path;
}

/**
 * A disposable extension directory. `drop` removes one class pair from the bundle and its rule;
 * `carry` adds one, which is how a fixture comes to honour a curated anchor at all — the synthetic
 * bundle's own modules are named `f00000` upwards and answer none of them.
 */
function fixture(
  options: {
    readonly version?: string;
    readonly drop?: string;
    readonly carry?: { readonly module: string; readonly local: string };
  } = {},
): string {
  const ext = tempDir("rigline-flow-");
  const { js, css } = harvestableWebview();
  const local = options.drop;
  // One pair, from one module, removed the way an upstream rename removes it: gone from the map
  // and gone from the stylesheet, so no module reads as partially harvested either.
  let bundle = local ? js.replace(`${local}:"${local}_f00000",`, "") : js;
  let styles = local ? css.replace(`.${local}_f00000{}`, "") : css;
  if (options.carry) {
    // Bound to a variable and read back through it, because the site count is harvested from those
    // accesses and an anchor whose module is never counted reads as unverified rather than unique.
    const { module, local: name } = options.carry;
    const value = `${name}_${module}`;
    bundle += `;
var carried={${name}:"${value}"};var carriedUse=[carried.${name}]`;
    styles += `.${value}{}`;
  }

  mkdirSync(join(ext, "webview"), { recursive: true });
  writeFileSync(join(ext, "webview", "index.js"), bundle);
  writeFileSync(join(ext, "webview", "index.css"), styles);
  // The tail carries a byte a patch can target, as `writeFixtureExtension` does. It adds no reply,
  // so every harvest over this fixture counts exactly what it counted before.
  writeFileSync(
    join(ext, "extension.js"),
    `${harvestableHostReplies()};function listSessions(){return {dir:this.cwd,includeWorktrees:!1}}`,
  );
  writeFileSync(
    join(ext, "package.json"),
    JSON.stringify({ version: options.version ?? "2.1.270" }),
  );
  return ext;
}

function payload(): string {
  return writePayload(tempDir("rigline-payload-"));
}

/** A plugin root holding one plugin, declaring `uses`. */
function pluginRoot(name: string, uses: Record<string, unknown>): string {
  const root = tempDir("rigline-plugins-");
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "rigline.json"),
    JSON.stringify({ api: 1, name, entry: "index.js", uses }),
  );
  writeFileSync(join(dir, "index.js"), "export default { setup() {} };\n");
  return root;
}

/** Another plugin in a root `pluginRoot` already made; discovery sorts by name. */
function addPlugin(root: string, name: string, uses: Record<string, unknown>): void {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "rigline.json"),
    JSON.stringify({ api: 1, name, entry: "index.js", uses }),
  );
  writeFileSync(join(dir, "index.js"), "export default { setup() {} };\n");
}

function configWith(disabled: readonly string[]): string {
  const path = join(tempDir("rigline-config-"), "config.yaml");
  writeFileSync(path, `disabled: [${disabled.join(", ")}]\n`);
  return path;
}

function plugins(root: string): { roots: string[]; configPath: string } {
  return { roots: [root], configPath: configWith([]) };
}

/**
 * A plugin root whose one plugin substitutes bytes in `extension.js`, as `worktree` does.
 * `missing` aims it at bytes the host fixture does not carry, so it cannot apply.
 */
function patchingPluginRoot(
  name: string,
  options: { readonly missing?: boolean; readonly required?: boolean } = {},
): string {
  const root = tempDir("rigline-plugins-");
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  const target = options.missing ? "includeNothing:!1" : "includeWorktrees:!1";
  // Equal byte length, against a string the host fixture really carries unless told otherwise.
  writeFileSync(
    join(dir, "rigline.json"),
    JSON.stringify({
      api: 1,
      name,
      entry: "index.js",
      patches: [
        {
          find: target,
          replace: `${target.slice(0, -1)}0`,
          why: "steers the worktree list",
          required: options.required ?? false,
        },
      ],
    }),
  );
  writeFileSync(join(dir, "index.js"), "export default { setup() {} };\n");
  return root;
}

/**
 * The one that cost a weekly false alarm.
 *
 * `hostChanged` only ever describes work this run just did — `check` reports it false by
 * construction — so it is not a person being needed, and a bundled plugin that patches the host
 * made every install from vanilla exit non-zero having succeeded completely. The companion read
 * that exit code and painted `install failed` over it.
 */
describe("a host patch is not a person being needed", () => {
  it("changes extension.js and still wants nobody", () => {
    const ext = fixture();
    const report = update({
      exts: [ext],
      dir: tempDir("rigline-cwd-"),
      payloadDir: payload(),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
      plugins: plugins(patchingPluginRoot("worktree-toggle")),
    });

    expect(report.versions[0]?.hostChanged).toBe(true);
    expect(report.attention).toEqual([]);
  });

  it("still says so where a person reads it", () => {
    const ext = fixture();
    const report = update({
      exts: [ext],
      dir: tempDir("rigline-cwd-"),
      payloadDir: payload(),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
      plugins: plugins(patchingPluginRoot("worktree-toggle")),
    });

    // Out of `attention`, not out of the report: the reload is still the thing to do next.
    expect(formatFlow(report)).toMatch(/extension\.js changed/);
  });
});

/** The kernel's reading of a patch that did not apply, made where a person reads it (D98). */
describe("a host patch that did not apply", () => {
  it("refuses its plugin when the patch is required, from install and from check alike", () => {
    for (const run of ["install", "check"] as const) {
      const options = {
        exts: [fixture()],
        dir: tempDir("rigline-cwd-"),
        baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
        plugins: plugins(patchingPluginRoot("strict", { missing: true, required: true })),
      };
      const report =
        run === "install" ? update({ ...options, payloadDir: payload() }) : check(options);
      expect(report.versions[0]?.verdicts[0]?.refusal).toMatch(
        /^required host patch did not apply/,
      );
      expect(report.waiting.filter((line) => line.includes('refuses "strict"'))).toHaveLength(1);
      expect(formatFlow(report)).toContain("loading: none");
    }
  });

  it("is a gap when the patch is optional, and the plugin still loads", () => {
    const report = update({
      exts: [fixture()],
      payloadDir: payload(),
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
      plugins: plugins(patchingPluginRoot("relaxed", { missing: true })),
    });
    const verdict = report.versions[0]?.verdicts[0];
    expect(verdict?.refusal).toBeNull();
    expect(verdict?.missingOptional).toEqual([
      "its host patch did not apply: anchor not found in the host bundle",
    ]);
    expect(report.waiting.some((line) => line.includes('"relaxed" loads without'))).toBe(true);
    expect(formatFlow(report)).toContain("loading: relaxed");
  });
});

describe("recordBaseline: false (D118)", () => {
  it("injects, and writes neither the baseline nor drift.txt", () => {
    const ext = fixture();
    const home = tempDir("rigline-home-");
    const report = update({
      exts: [ext],
      dir: tempDir("rigline-cwd-"),
      payloadDir: payload(),
      baselinePath: join(home, "baseline.json"),
      driftPath: join(home, "drift.txt"),
      recordBaseline: false,
    });
    expect(report.versions[0]?.injected).toBe(true);
    expect(report.wrote).toEqual([]);
    expect(existsSync(join(home, "baseline.json"))).toBe(false);
  });
});

describe("check", () => {
  it("writes nothing, and says so by leaving wrote empty", () => {
    const ext = fixture();
    const home = tempDir("rigline-home-");
    const report = check({
      exts: [ext],
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(home, "baseline.json"),
    });
    expect(report.wrote).toEqual([]);
    expect(report.versions).toHaveLength(1);
    expect(report.versions[0]?.action).toBeNull();
    expect(readFileSync(join(ext, "webview", "index.js"), "utf8")).not.toContain("rigline/pre.js");
  });

  it("names the plugin and the identifier a version would refuse, without refusing the install", () => {
    const ext = fixture({ drop: "local3" });
    const report = check({
      exts: [ext],
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
      plugins: plugins(pluginRoot("needy", { classes: { f00000: ["local3"] } })),
    });
    const verdict = report.versions[0]?.verdicts[0];
    expect(verdict?.plugin).toBe("needy");
    expect(verdict?.refusal).toBe("unknown class f00000.local3");
    expect(report.waiting.some((line) => line.includes('refuses "needy"'))).toBe(true);
  });

  it("reports the same identifier as a degradation when it was declared optional", () => {
    const ext = fixture({ drop: "local3" });
    const report = check({
      exts: [ext],
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
      plugins: plugins(pluginRoot("relaxed", { optional: { classes: { f00000: ["local3"] } } })),
    });
    const verdict = report.versions[0]?.verdicts[0];
    expect(verdict?.refusal).toBeNull();
    expect(verdict?.missingOptional).toEqual(["unknown class f00000.local3"]);
    expect(report.waiting.some((line) => line.includes("loads without"))).toBe(true);
  });

  it("counts raw class pairs, which are the dependencies no anchor-table fix can reach", () => {
    const ext = fixture();
    const report = check({
      exts: [ext],
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
      plugins: plugins(pluginRoot("raw", { classes: { f00000: ["local1", "local2"] } })),
    });
    expect(report.versions[0]?.verdicts[0]?.rawClasses).toBe(2);
  });

  it("wants nobody when every declaration holds", () => {
    const options = {
      exts: [fixture()],
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
      plugins: plugins(pluginRoot("fine", { classes: { f00000: ["local1"] } })),
    };
    update({ ...options, payloadDir: payload() });
    const report = check(options);
    expect(report.attention).toEqual([]);
    // The synthetic bundle carries none of the curated anchors, so the table misses every one.
    expect(report.waiting).toEqual([expect.stringContaining("the anchor table does not resolve")]);
  });

  it("wants a person for a version that is not injected (W23)", () => {
    const report = check({
      exts: [fixture()],
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
      restoredPath: join(tempDir("rigline-home-"), "restored"),
    });
    expect(report.attention).toContainEqual(
      expect.stringMatching(/^[\d.]+: not injected; `rigline install` injects it$/),
    );
  });

  it("says instead that a restore is holding Rigline out, and wants nobody for it", () => {
    const restoredPath = join(tempDir("rigline-home-"), "restored");
    writeFileSync(restoredPath, "2026-09-29T00:00:00.000Z\n");
    const report = check({
      exts: [fixture()],
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
      restoredPath,
    });
    expect(report.attention.some((line) => line.includes("not injected"))).toBe(false);
    expect(report.configNotes).toContain(
      `Rigline is out since \`rigline restore\` at ${restoredAt("2026-09-29T00:00:00.000Z")}; ` +
        "`rigline install` puts it back",
    );
  });
});

/**
 * The lines somebody reads when a plugin is missing from their panel. There are three reasons it
 * can be, and the report has to tell them apart: this version refuses it, they switched it off, or
 * it is loading and the problem is elsewhere.
 */
describe("the report a person reads", () => {
  /** The one `loading:` line, so an assertion is about the whole list and not a substring of it. */
  function loadingLine(text: string): string {
    const line = text.split("\n").find((l) => l.trim().startsWith("loading:"));
    return line?.trim() ?? "no loading line";
  }

  it("leaves a refused plugin out of the ones it says are loading", () => {
    const ext = fixture({ drop: "local3" });
    const root = pluginRoot("fine", { classes: { f00000: ["local1"] } });
    addPlugin(root, "needy", { classes: { f00000: ["local3"] } });
    const text = formatFlow(
      check({
        exts: [ext],
        dir: tempDir("rigline-cwd-"),
        baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
        plugins: { roots: [root], configPath: configWith([]) },
      }),
    );
    // Enabled means "not switched off", so the two were once folded together and a plugin was
    // listed as loading beside its own refusal.
    expect(text).toContain('refuses "needy"');
    expect(loadingLine(text)).toBe("loading: fine");
  });

  it.each(["install", "check"] as const)(
    "says plainly from %s that a plugin calling an undeclared switch will be disabled",
    (kind) => {
      const root = pluginRoot("caller", {});
      writeFileSync(
        join(root, "caller", "index.js"),
        "export default { setup(ctx) { ctx.onToolUse(() => {}); } };\n",
      );
      const options = {
        exts: [fixture()],
        dir: tempDir("rigline-cwd-"),
        baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
        plugins: plugins(root),
      };
      const report =
        kind === "install" ? update({ ...options, payloadDir: payload() }) : check(options);

      expect(formatFlow(report)).toContain(
        'caller: calls onToolUse/onToolResult() without declaring "tools": it will throw and disable the plugin',
      );
      expect(report.attention.some((line) => line.includes("onToolUse"))).toBe(false);
    },
  );

  it("wants a person for a layout place this version cannot read (W45)", () => {
    const configPath = join(tempDir("rigline-config-"), "config.yaml");
    writeFileSync(configPath, "layout:\n  rigrow: [fine/badge]\n");
    const report = update({
      exts: [fixture()],
      payloadDir: payload(),
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
      plugins: { roots: [pluginRoot("fine", {})], configPath },
    });

    const line = report.attention.find((l) => l.includes('"rigrow" is not a place'));
    expect(line).toMatch(/run `rigline update` if a later Rigline wrote it$/);
    expect(report.configNotes.some((l) => l.includes('"rigrow"'))).toBe(false);
  });

  it("names a plugin switched off in config, which nothing else accounts for", () => {
    const ext = fixture();
    const root = pluginRoot("fine", { classes: { f00000: ["local1"] } });
    addPlugin(root, "quiet", { classes: { f00000: ["local1"] } });
    const text = formatFlow(
      check({
        exts: [ext],
        dir: tempDir("rigline-cwd-"),
        baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
        plugins: { roots: [root], configPath: configWith(["quiet"]) },
      }),
    );
    expect(text).toContain("switched off: quiet");
    expect(loadingLine(text)).toBe("loading: fine");
  });

  it("says loading: none rather than going quiet when nothing will load", () => {
    const ext = fixture({ drop: "local3" });
    const text = formatFlow(
      check({
        exts: [ext],
        dir: tempDir("rigline-cwd-"),
        baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
        plugins: plugins(pluginRoot("needy", { classes: { f00000: ["local3"] } })),
      }),
    );
    expect(loadingLine(text)).toBe("loading: none");
  });

  it("injects around a plugin whose manifest does not hold, and names it for a person (P3)", () => {
    const root = pluginRoot("fine", { classes: { f00000: ["local1"] } });
    addPlugin(root, "newer", {});
    const manifest = join(root, "newer", "rigline.json");
    writeFileSync(manifest, JSON.stringify({ api: 1, name: "newer", entry: "index.js", later: 1 }));

    const report = update({
      exts: [fixture()],
      payloadDir: payload(),
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
      plugins: plugins(root),
    });

    expect(report.versions[0]?.action).toBe("injected");
    expect(report.versions[0]?.enabled).toEqual(["fine"]);
    expect(report.attention).toContainEqual(
      `"newer" is not loaded: ${manifest} does not hold: "later" is not a key this version of Rigline knows; fix it if it is a typo, or run \`rigline update\` if the plugin was written for a later Rigline`,
    );
  });

  it("ends with the reload, then what waits on a release, then what needs a person, last", () => {
    const root = pluginRoot("needy", { classes: { f00000: ["local3"] } });
    const text = formatFlow(
      update({
        exts: [fixture({ drop: "local3" })],
        payloadDir: payload(),
        dir: tempDir("rigline-cwd-"),
        baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
        plugins: { ...plugins(root), addedRoot: root },
      }),
    );
    const sections = text.split("\n\n");
    expect(sections.at(-3)).toBe("Reload with Developer: Reload Webviews (current window only).");
    // The companion reads these two headings as they are written here.
    expect(sections.at(-2)).toMatch(
      /^Waiting on a release:\n {2}- 2\.1\.270: the anchor table does not resolve/,
    );
    expect(sections.at(-1)).toMatch(/^Needs you:\n {2}- 2\.1\.270 refuses "needy"/);
  });

  it("says there is nothing to reload when the run changed nothing, rather than asking", () => {
    const options = {
      exts: [fixture()],
      payloadDir: payload(),
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
      plugins: plugins(pluginRoot("fine", { classes: { f00000: ["local1"] } })),
    };
    update(options);
    const text = formatFlow(update(options));
    expect(text).toContain("2.1.270: already current");
    expect(text).toContain("Nothing to reload: this run changed nothing in Claude Code.");
    expect(text).not.toContain("Reload");
  });

  it("puts versions in the same state on one line, newest first", () => {
    const text = formatFlow(
      update({
        exts: [fixture({ version: "2.1.268" }), fixture({ version: "2.1.270" })],
        payloadDir: payload(),
        dir: tempDir("rigline-cwd-"),
        baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
      }),
    );
    expect(text.split("\n")[0]).toBe("2.1.270, 2.1.268: injected");
  });

  it("says a config note once, however many versions there are", () => {
    const text = formatFlow(
      update({
        exts: [fixture({ version: "2.1.268" }), fixture({ version: "2.1.270" })],
        payloadDir: payload(),
        dir: tempDir("rigline-cwd-"),
        baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
        plugins: { roots: [], configPath: configWith(["ghost"]) },
      }),
    );
    expect(text.split('disables "ghost"')).toHaveLength(2);
  });

  it("owes no reload from check, which writes nothing", () => {
    const text = formatFlow(
      check({
        exts: [fixture()],
        dir: tempDir("rigline-cwd-"),
        baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
      }),
    );
    expect(text).toContain("2.1.270: not injected");
    expect(text).not.toMatch(/reload/i);
  });

  it("needs a person for a token file that holds no token, from install and from check", () => {
    const tokenPath = join(tempDir("rigline-home-"), "token");
    writeFileSync(tokenPath, "not a token\n");
    const options = {
      exts: [fixture()],
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
      plugins: { ...plugins(pluginRoot("fine", {})), tokenPath },
    };
    for (const report of [update({ ...options, payloadDir: payload() }), check(options)]) {
      expect(
        report.attention.filter((line) => line.includes("does not hold a token")),
      ).toHaveLength(1);
    }
  });
});

/** Who can end it: the person at this machine, or whoever makes the next release (D153). */
describe("what needs you, and what waits on a release", () => {
  const options = () => ({
    payloadDir: payload(),
    dir: tempDir("rigline-cwd-"),
    baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
  });

  it("needs you for a plugin you added that is refused, naming what you can do", () => {
    const added = pluginRoot("mine", { classes: { f00000: ["local3"] } });
    const ours = pluginRoot("ours", { classes: { f00000: ["local3"] } });
    const ext = fixture({ drop: "local3" });
    const report = update({
      ...options(),
      exts: [ext],
      plugins: { roots: [added, ours], addedRoot: added, configPath: configWith([]) },
    });
    expect(report.attention).toEqual([
      '2.1.270 refuses "mine": unknown class f00000.local3; `rigline update` may have a fix, and ' +
        "`rigline disable mine` switches it off",
    ]);
    expect(report.waiting).toContain('2.1.270 refuses "ours": unknown class f00000.local3');
    expect(flowExit(report)).toBe(1);
    // And the panel is told which is which, so its pill sorts them the same way.
    const registry = readFileSync(join(ext, "webview", "rigline", "registry.js"), "utf8");
    expect(registry).toMatch(/"name":"mine".*"added":true/);
    expect(registry).toMatch(/"name":"ours".*"added":false/);
  });

  it("waits for a part a plugin you added loads without, since it loads", () => {
    const added = pluginRoot("mine", { optional: { classes: { f00000: ["local3"] } } });
    const report = update({
      ...options(),
      exts: [fixture({ drop: "local3" })],
      plugins: { ...plugins(added), addedRoot: added },
    });
    expect(report.attention).toEqual([]);
    expect(report.waiting.some((line) => line.includes('"mine" loads without'))).toBe(true);
    expect(flowExit(report)).toBe(0);
  });

  it("needs you for an anchor only your anchors.json has, and waits for one of the table's", () => {
    const path = anchorsFile({
      anchors: {
        myButton: {
          module: "f99999",
          local: "nope",
          kind: "singleton",
          description: "A button.",
          why: "a guess that does not land",
        },
      },
    });
    const ext = fixture();
    const report = update({ ...options(), exts: [ext], plugins: plugins(pluginRoot("fine", {})) });
    expect(report.attention).toEqual([
      `2.1.270: ${path} adds myButton, which this version does not resolve`,
    ]);
    expect(readFileSync(join(ext, "webview", "rigline", "registry.js"), "utf8")).toContain(
      'overridden = ["myButton"]',
    );
    expect(report.waiting).toEqual([expect.stringMatching(/does not resolve .*composer/)]);
    expect(report.waiting.join("\n")).not.toContain("myButton");
  });

  it("exits 1 for a version left without Rigline, though nothing needs you", () => {
    const unreadable = fixture({ version: "2.1.290" });
    writeFileSync(join(unreadable, "webview", "index.js"), "var nothing=1;");
    const report = update({ ...options(), exts: [unreadable] });
    expect(report.attention).toEqual([]);
    expect(flowExit(report)).toBe(1);

    // One an earlier run injected keeps that injection, so nothing is left out (D104).
    const versions = report.versions.map((v) => ({ ...v, injected: true }));
    expect(flowExit({ ...report, versions })).toBe(0);
  });
});

describe("the mark restore leaves (D111)", () => {
  it("keeps the companion's install out of every version, and releases the lock", () => {
    const ext = fixture();
    const before = readFileSync(join(ext, "webview", "index.js"));
    const restoredMark = join(home, "restored");
    writeFileSync(restoredMark, "2026-09-27T00:00:00.000Z\n");
    const options = {
      exts: [ext],
      payloadDir: payload(),
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
    };

    expect(() => update({ ...options, restoredMark })).toThrow(
      `nothing injected: \`rigline restore\` took Rigline out at ${restoredAt("2026-09-27T00:00:00.000Z")}`,
    );
    expect(readFileSync(join(ext, "webview", "index.js")).equals(before)).toBe(true);
    expect(existsSync(join(ext, "webview", "rigline"))).toBe(false);

    rmSync(restoredMark);
    expect(update({ ...options, restoredMark }).versions[0]?.action).toBe("injected");
  });
});

describe("config.yaml (D110)", () => {
  function configText(text: string): string {
    const path = join(tempDir("rigline-config-"), "config.yaml");
    writeFileSync(path, text);
    return path;
  }

  it("names a key it does not read under what needs you, once, and injects anyway", () => {
    const configPath = configText("disabled: []\ntheme: dark\n");
    const options = {
      exts: [fixture({ version: "2.1.268" }), fixture({ version: "2.1.270" })],
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
      plugins: { roots: [pluginRoot("fine", {})], configPath },
    };
    const installed = update({ ...options, payloadDir: payload() });
    expect(installed.versions.map((v) => v.action)).toEqual(["injected", "injected"]);
    for (const report of [installed, check(options)]) {
      expect(report.attention.filter((line) => line.includes('"theme"'))).toEqual([
        `${configPath} has "theme", which this version of Rigline does not know; fix it if it is a typo, or run \`rigline update\` if a later Rigline wrote it`,
      ]);
    }
  });

  it("writes nothing to any version when the file does not hold", () => {
    const exts = [fixture({ version: "2.1.268" }), fixture({ version: "2.1.270" })];
    const before = exts.map((ext) => readFileSync(join(ext, "webview", "index.js")));
    expect(() =>
      update({
        exts,
        payloadDir: payload(),
        dir: tempDir("rigline-cwd-"),
        baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
        plugins: { roots: [pluginRoot("fine", {})], configPath: configText("disabled: fine\n") },
      }),
    ).toThrow(/"disabled" must be a list of plugin names/);
    for (const [i, ext] of exts.entries()) {
      expect(existsSync(join(ext, "webview", "rigline"))).toBe(false);
      expect(readFileSync(join(ext, "webview", "index.js")).equals(before[i] as Buffer)).toBe(true);
    }
  });
});

describe("update", () => {
  it("injects every version, records a baseline, and reports what it wrote", () => {
    const older = fixture({ version: "2.1.268" });
    const newer = fixture({ version: "2.1.270" });
    const baselinePath = join(tempDir("rigline-home-"), "baseline.json");

    const report = update({
      exts: [older, newer],
      payloadDir: payload(),
      dir: tempDir("rigline-cwd-"),
      baselinePath,
    });

    expect(report.versions.map((v) => v.version)).toEqual(["2.1.268", "2.1.270"]);
    expect(report.versions.every((v) => v.action === "injected")).toBe(true);
    for (const ext of [older, newer]) {
      expect(readFileSync(join(ext, "webview", "index.js"), "utf8")).toContain("rigline/pre.js");
    }
    expect(report.wrote).toContain(baselinePath);
    expect(report.scan?.version).toBe("2.1.270");
  });

  it("injects around a plugin it would refuse rather than blocking on it (D27)", () => {
    const ext = fixture({ drop: "local3" });
    const root = pluginRoot("needy", { classes: { f00000: ["local3"] } });
    const report = update({
      exts: [ext],
      payloadDir: payload(),
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
      plugins: plugins(root),
    });

    expect(report.versions[0]?.action).toBe("injected");
    expect(readFileSync(join(ext, "webview", "index.js"), "utf8")).toContain("rigline/pre.js");
    expect(report.waiting.some((line) => line.includes("unknown class f00000.local3"))).toBe(true);
    // Still baked, so the kernel refuses it by name and the probe can say why. A plugin quietly
    // absent from the panel is the outcome this avoids.
    const registry = readFileSync(join(ext, "webview", "rigline", "registry.js"), "utf8");
    expect(registry).toContain('"name":"needy"');
  });

  it("diffs the newest version against the baseline the last run recorded", () => {
    const home = tempDir("rigline-home-");
    const baselinePath = join(home, "baseline.json");
    const before = fixture({ version: "2.1.268" });
    writeBaseline(baselinePath, generate(harvestAll(readBundles(before))).scan);

    const after = fixture({ version: "2.1.270", drop: "local3" });
    const report = update({
      exts: [after],
      payloadDir: payload(),
      dir: tempDir("rigline-cwd-"),
      baselinePath,
    });

    expect(report.baseline?.kind).toBe("recorded");
    const classes = report.diffs.find((d) => d.view === "classes.classes");
    expect(classes?.gone).toEqual(["local3_f00000"]);
    // One line by default, and the listing in a file: the next install moves the baseline (D98).
    expect(formatFlow(report)).toContain(`since 2.1.268: identifiers moved; the list is in`);
    expect(formatFlow(report)).not.toContain("local3_f00000");
    expect(formatFlow(report, { verbose: true })).toContain("local3_f00000");
    expect(readFileSync(report.driftFile ?? "", "utf8")).toContain("local3_f00000");

    // And kept by an install that finds nothing, as a second window's does seconds later: the
    // first one's report names the file. Its first line says which update it describes.
    const again = update({
      exts: [after],
      payloadDir: payload(),
      dir: tempDir("rigline-cwd-"),
      baselinePath,
    });
    expect(again.driftFile).toBeNull();
    expect(readFileSync(report.driftFile ?? "", "utf8")).toMatch(/^2\.1\.268 -> /);
  });

  it("points check at --verbose, since check writes no list", () => {
    const baselinePath = join(tempDir("rigline-home-"), "baseline.json");
    writeBaseline(baselinePath, generate(harvestAll(readBundles(fixture()))).scan);
    const report = check({
      exts: [fixture({ drop: "local3" })],
      dir: tempDir("rigline-cwd-"),
      baselinePath,
    });
    expect(report.driftFile).toBeNull();
    expect(formatFlow(report)).toContain("identifiers moved; check --verbose lists them");
  });

  it("rewrites a generated.ts the directory already has, and tells you to commit it", () => {
    const cwd = tempDir("rigline-cwd-");
    const before = fixture({ version: "2.1.268" });
    writeFileSync(join(cwd, "generated.ts"), generate(harvestAll(readBundles(before))).source);

    const after = fixture({ version: "2.1.270" });
    const report = update({
      exts: [after],
      payloadDir: payload(),
      dir: cwd,
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
      codegen: true,
    });

    expect(report.baseline?.kind).toBe("generated");
    expect(report.wrote).toContain(join(cwd, "generated.ts"));
    expect(readFileSync(join(cwd, "generated.ts"), "utf8")).toContain(
      'EXTENSION_VERSION = "2.1.270"',
    );
    expect(report.attention.some((line) => line.includes("commit it"))).toBe(true);
  });

  it("leaves a CRLF checkout of the same generated.ts alone, and needs nobody over it (W39)", () => {
    const cwd = tempDir("rigline-cwd-");
    const ext = fixture();
    const crlf = generate(harvestAll(readBundles(ext)))
      .source.split("\n")
      .join(String.fromCharCode(13, 10));
    writeFileSync(join(cwd, "generated.ts"), crlf);

    const report = update({
      exts: [ext],
      payloadDir: payload(),
      dir: cwd,
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
      codegen: true,
    });

    expect(report.baseline?.kind).toBe("generated");
    expect(report.wrote.some((p) => p.endsWith("generated.ts"))).toBe(false);
    expect(report.attention.some((line) => line.includes("generated.ts"))).toBe(false);
    expect(readFileSync(join(cwd, "generated.ts"), "utf8")).toBe(crlf);
  });

  it("creates no generated.ts for a directory that does not keep one", () => {
    const cwd = tempDir("rigline-cwd-");
    const report = update({
      exts: [fixture()],
      payloadDir: payload(),
      dir: cwd,
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
      codegen: true,
    });
    expect(report.wrote.some((p) => p.endsWith("generated.ts"))).toBe(false);
  });
});

describe("a refused version (D104)", () => {
  /** A whole directory whose bundle this Rigline cannot read: every layer finds nothing. */
  function unreadable(version: string): string {
    const ext = fixture({ version });
    writeFileSync(join(ext, "webview", "index.js"), "var nothing=1;");
    return ext;
  }

  it("injects every other version when the newest cannot be read, and moves no baseline", () => {
    const cwd = tempDir("rigline-cwd-");
    const older = fixture({ version: "2.1.268" });
    writeFileSync(join(cwd, "generated.ts"), generate(harvestAll(readBundles(older))).source);
    const committed = readFileSync(join(cwd, "generated.ts"), "utf8");
    const baselinePath = join(tempDir("rigline-home-"), "baseline.json");
    const newer = unreadable("2.1.290");

    const report = update({
      exts: [older, newer],
      payloadDir: payload(),
      dir: cwd,
      baselinePath,
      codegen: true,
    });

    expect(report.versions.map((v) => v.refused?.kind ?? null)).toEqual([null, "unreadable"]);
    expect(readFileSync(join(older, "webview", "index.js"), "utf8")).toContain("rigline/pre.js");
    expect(readFileSync(join(newer, "webview", "index.js"), "utf8")).not.toContain(
      "rigline/pre.js",
    );
    expect(existsSync(join(newer, "webview", "rigline"))).toBe(false);
    expect(report.waiting).toContainEqual(
      expect.stringMatching(
        /^2\.1\.290 was not injected: Rigline cannot read this version of Claude Code, and needs an update for it \(classes: found 0 modules/,
      ),
    );
    // Neither may move back to 2.1.268 just because it was the newest that could be read.
    expect(report.scan).toBeNull();
    expect(existsSync(baselinePath)).toBe(false);
    expect(readFileSync(join(cwd, "generated.ts"), "utf8")).toBe(committed);

    const text = formatFlow(report);
    expect(text).toContain("2.1.290: not injected, Rigline cannot read it");
    expect(text).toContain("2.1.268: injected");
  });

  it("injects the newer version when an older one cannot be read, which used to stop the run", () => {
    const older = unreadable("2.1.268");
    const newer = fixture({ version: "2.1.270" });
    const baselinePath = join(tempDir("rigline-home-"), "baseline.json");

    const report = update({
      exts: [older, newer],
      payloadDir: payload(),
      dir: tempDir("rigline-cwd-"),
      baselinePath,
    });

    expect(report.versions.map((v) => v.refused?.kind ?? null)).toEqual(["unreadable", null]);
    expect(readFileSync(join(newer, "webview", "index.js"), "utf8")).toContain("rigline/pre.js");
    // The newest was read, so the baseline moves as it always has.
    expect(report.scan?.version).toBe("2.1.270");
    expect(report.wrote).toContain(baselinePath);
  });

  it("refuses a damaged version, says what it is, and injects the one beside it", () => {
    const whole = fixture({ version: "2.1.268" });
    const half = fixture({ version: "2.1.270" });
    rmSync(join(half, "webview", "index.css"));

    const report = update({
      exts: [whole, half],
      payloadDir: payload(),
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
    });

    expect(report.versions[1]?.refused?.kind).toBe("damaged");
    expect(report.attention).toContainEqual(
      expect.stringMatching(
        /^2\.1\.270 was not injected: webview\/index\.css is missing\. VS Code puts a version in place whole/,
      ),
    );
    expect(formatFlow(report)).toContain("2.1.270: not injected, damaged");
    expect(readFileSync(join(whole, "webview", "index.js"), "utf8")).toContain("rigline/pre.js");
    expect(existsSync(join(half, "webview", "index.js.orig"))).toBe(false);
  });

  it("refuses a version the filesystem will not let it write, and injects the one beside it", () => {
    const blocked = fixture({ version: "2.1.268" });
    const whole = fixture({ version: "2.1.270" });
    // A file where the payload directory goes, so making it fails as a locked one would.
    writeFileSync(join(blocked, "webview", "rigline"), "");

    const report = update({
      exts: [blocked, whole],
      payloadDir: payload(),
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
    });

    expect(report.versions.map((v) => v.refused?.kind ?? null)).toEqual(["filesystem", null]);
    expect(report.attention).toContainEqual(
      expect.stringMatching(/^2\.1\.268 was not injected: the filesystem refused \(E/),
    );
    expect(readFileSync(join(whole, "webview", "index.js"), "utf8")).toContain("rigline/pre.js");
  });

  it.each([
    [
      "a package.json cut short",
      (ext: string) => writeFileSync(join(ext, "package.json"), '{"ver'),
    ],
    ["no extension.js", (ext: string) => rmSync(join(ext, "extension.js"))],
    ["only a package.json", (ext: string) => rmSync(join(ext, "webview"), { recursive: true })],
  ])("reports a version with %s from check, and the rest", (_what, damage) => {
    const broken = fixture({ version: "2.1.260" });
    damage(broken);

    const report = check({
      exts: [broken, fixture({ version: "2.1.268" })],
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
    });

    expect(report.versions.map((v) => v.refused?.kind ?? null)).toEqual(["damaged", null]);
  });

  it("reports the same from check, which used to report nothing at all", () => {
    const report = check({
      exts: [fixture({ version: "2.1.268" }), unreadable("2.1.290")],
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
    });

    expect(report.versions.map((v) => v.refused?.kind ?? null)).toEqual([null, "unreadable"]);
    expect(report.waiting).toContainEqual(
      expect.stringMatching(/^2\.1\.290: Rigline cannot read this version of Claude Code/),
    );
    expect(formatFlow(report)).toContain("2.1.290: not injected, Rigline cannot read it");
  });

  it("still stops when Rigline's own build is broken, which is no one version's problem (D27)", () => {
    const broken = payload();
    rmSync(join(broken, "post.js"));
    expect(() =>
      update({
        exts: [fixture({ version: "2.1.268" }), fixture({ version: "2.1.270" })],
        payloadDir: broken,
        dir: tempDir("rigline-cwd-"),
        baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
      }),
    ).toThrow(/payload is missing post\.js/);
  });
});

describe("a leftover (D113)", () => {
  /** A whole version, and what an install left in one VS Code deleted under it. */
  function extensionsWithLeftover(): { extensionsDir: string; whole: string; leftover: string } {
    const extensionsDir = tempDir("rigline-extensions-");
    const whole = join(extensionsDir, "anthropic.claude-code-2.1.283-win32-x64");
    cpSync(fixture({ version: "2.1.283" }), whole, { recursive: true });
    const leftover = join(extensionsDir, "anthropic.claude-code-2.1.280-win32-x64");
    mkdirSync(join(leftover, "webview", "rigline", "runtime"), { recursive: true });
    writeFileSync(join(leftover, "webview", "rigline", "pre.js"), "");
    return { extensionsDir, whole, leftover };
  }

  it("is removed by install, and needs nobody", () => {
    const { extensionsDir, whole, leftover } = extensionsWithLeftover();

    const report = update({
      extensionsDir,
      payloadDir: payload(),
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
    });

    expect(existsSync(leftover)).toBe(false);
    expect(report.cleared).toEqual([leftover]);
    expect(report.versions.map((v) => v.ext)).toEqual([whole]);
    expect(report.attention.join("\n")).not.toContain("2.1.280");
    expect(formatFlow(report)).not.toContain("removed:");
    expect(formatFlow(report, { verbose: true })).toContain(`removed: ${leftover}`);
  });

  it("is passed over by check, which removes nothing", () => {
    const { extensionsDir, whole, leftover } = extensionsWithLeftover();

    const report = check({
      extensionsDir,
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
    });

    expect(existsSync(leftover)).toBe(true);
    expect(report.cleared).toEqual([]);
    expect(report.versions.map((v) => v.ext)).toEqual([whole]);
    expect(report.attention.join("\n")).not.toContain("2.1.280");
  });
});

describe("a version VS Code deletes while the run is at it (D113)", () => {
  /** Versions in one listing, oldest first. */
  function installed(...versions: string[]): { extensionsDir: string; exts: string[] } {
    const extensionsDir = tempDir("rigline-extensions-");
    const exts = versions.map((version) => {
      const ext = join(extensionsDir, `anthropic.claude-code-${version}-win32-x64`);
      cpSync(fixture({ version }), ext, { recursive: true });
      return ext;
    });
    return { extensionsDir, exts };
  }

  /** The first half of VS Code's delete, which takes the whole directory out of the way at once. */
  function deleteAsVsCode(ext: string): void {
    if (existsSync(ext)) renameSync(ext, `${ext}.712f3c1e.vsctmp`);
  }

  /** The install's own `mkdir` landing after the delete. */
  function remake(ext: string): void {
    mkdirSync(join(ext, "webview", "rigline"), { recursive: true });
    writeFileSync(join(ext, "webview", "rigline", "pre.js"), "");
  }

  it.each([
    [
      "while it is sampled, and the one after it",
      (a: string, b: string) => [a, b].map(deleteAsVsCode),
    ],
    [
      "and the install makes its directory again",
      (a: string, b: string) => {
        deleteAsVsCode(a);
        deleteAsVsCode(b);
        remake(a);
      },
    ],
  ])("needs nobody when it goes %s", (_when, deletion) => {
    const { extensionsDir, exts } = installed("2.1.336", "2.1.337", "2.1.340");
    const [first, second, newest] = exts as [string, string, string];
    let deleted = false;

    const report = update({
      extensionsDir,
      payloadDir: payload(),
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
      // The first sleep is inside the first version's install, after its files were found whole.
      wholeness: {
        sleep: () => {
          if (!deleted) deletion(first, second);
          deleted = true;
        },
      },
    });

    expect(report.versions.map((v) => v.ext)).toEqual([newest]);
    expect(report.attention.join("\n")).not.toMatch(/2\.1\.33[67]/);
    expect(readFileSync(join(newest, "webview", "index.js"), "utf8")).toContain("rigline/pre.js");
    expect(report.scan?.version).toBe("2.1.340");
    expect(existsSync(first)).toBe(false);
  });

  it("needs nobody from check either", () => {
    const { extensionsDir, exts } = installed("2.1.336", "2.1.340");
    const [first, newest] = exts as [string, string];

    const report = check({
      extensionsDir,
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
      // Read straight after the listing, which is where the delete has to land.
      get anchorsPath() {
        deleteAsVsCode(first);
        return join(home, "anchors.json");
      },
    });

    expect(report.versions.map((v) => v.ext)).toEqual([newest]);
    expect(report.attention.join("\n")).not.toContain("2.1.336");
  });

  it("is still reported when the directory was named, not listed", () => {
    const gone = join(tempDir("rigline-extensions-"), "anthropic.claude-code-2.1.336-win32-x64");

    const report = update({
      exts: [gone],
      payloadDir: payload(),
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
    });

    expect(report.versions.map((v) => v.refused?.kind)).toEqual(["damaged"]);
  });
});

/**
 * Another engine, as a separate process: it takes the lock and rewrites `extension.js` with the
 * bytes already there until the flow says it is waiting, then goes on for longer than the stability
 * sample, and releases. `done` says how many writes landed after the flow began waiting.
 */
const OTHER_ENGINE = `
import { closeSync, existsSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
const [lock, target, waiting, done] = process.argv.slice(2);
const fd = openSync(lock, "wx");
writeFileSync(fd, JSON.stringify({ pid: process.pid, since: new Date().toISOString(), what: "another engine" }));
closeSync(fd);
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const bytes = readFileSync(target);
const deadline = Date.now() + 20000;
while (!existsSync(waiting) && Date.now() < deadline) {
  writeFileSync(target, bytes);
  pause(20);
}
let after = 0;
for (; existsSync(waiting) && after < 10; after++) {
  writeFileSync(target, bytes);
  pause(50);
}
writeFileSync(done, String(after));
rmSync(lock);
`;

describe("two engines at once (D105)", () => {
  it("waits for the other engine's writes rather than refusing them as still being written", async () => {
    const ext = fixture();
    const lock = join(home, "inject.lock");
    const options = {
      exts: [ext],
      payloadDir: payload(),
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(home, "baseline.json"),
      lock: { path: lock },
    };
    // Injected already, as the other engine will have done by the time this one gets the lock.
    update(options);

    const scratch = tempDir("rigline-race-");
    const script = join(scratch, "engine.mjs");
    const waiting = join(scratch, "waiting");
    const done = join(scratch, "done");
    writeFileSync(script, OTHER_ENGINE);
    const child = spawn(
      process.execPath,
      [script, lock, join(ext, "extension.js"), waiting, done],
      {
        stdio: "ignore",
      },
    );
    const exited = new Promise((resolve) => child.on("exit", resolve));
    const until = Date.now() + 10_000;
    while (!existsSync(lock) && Date.now() < until) sleepSync(10);

    // The real stability sample. Without the lock this run reads the other engine's writes half-done.
    const report = updateFlow({
      ...options,
      lock: { path: lock, onWait: () => writeFileSync(waiting, "") },
    });
    await exited;

    expect(readFileSync(done, "utf8")).toBe("10");
    expect(report.versions[0]?.refused).toBeNull();
    expect(formatFlow(report)).toContain("2.1.270: already current");
    expect(existsSync(lock)).toBe(false);
  }, 30_000);
});

describe("the baseline", () => {
  it("prefers the directory's own generated.ts to whatever the last run recorded", () => {
    const cwd = tempDir("rigline-cwd-");
    const home = tempDir("rigline-home-");
    const baselinePath = join(home, "baseline.json");
    writeBaseline(
      baselinePath,
      generate(harvestAll(readBundles(fixture({ version: "2.1.1" })))).scan,
    );
    writeFileSync(
      join(cwd, "generated.ts"),
      generate(harvestAll(readBundles(fixture({ version: "2.1.2" })))).source,
    );

    const baseline = readBaseline(cwd, baselinePath);
    expect(baseline?.kind).toBe("generated");
    expect(baseline?.scan.version).toBe("2.1.2");
  });

  it("round-trips a scan through the generated file it was rendered into", () => {
    const cwd = tempDir("rigline-cwd-");
    const generated = generate(harvestAll(readBundles(fixture({ version: "2.1.9" }))));
    const path = join(cwd, "generated.ts");
    writeFileSync(path, generated.source);
    expect(readGeneratedScan(path)).toEqual(generated.scan);
  });

  it("refuses a file that is not one of ours rather than reading a wrong baseline", () => {
    const cwd = tempDir("rigline-cwd-");
    const path = join(cwd, "generated.ts");
    writeFileSync(path, "export const SOMETHING_ELSE = 1;\n");
    expect(() => readGeneratedScan(path)).toThrow(/carries no SCAN/);
  });

  it("is null on a first run, which is a state and not an error", () => {
    expect(
      readBaseline(tempDir("rigline-cwd-"), join(tempDir("rigline-home-"), "b.json")),
    ).toBeNull();
  });

  it.each([
    ["somebody else's", "export const SOMETHING_ELSE = 1;\n"],
    [
      "the scaffold's placeholder",
      readFileSync(
        fileURLToPath(new URL("../../../create-plugin/template/generated.ts", import.meta.url)),
        "utf8",
      ),
    ],
  ])("passes over %s generated.ts for the recorded baseline", (_whose, text) => {
    const cwd = tempDir("rigline-cwd-");
    writeFileSync(join(cwd, "generated.ts"), text);
    const baselinePath = join(tempDir("rigline-home-"), "baseline.json");
    writeBaseline(
      baselinePath,
      generate(harvestAll(readBundles(fixture({ version: "2.1.1" })))).scan,
    );

    expect(readBaseline(cwd, baselinePath)?.kind).toBe("recorded");
  });

  it("neither reads nor rewrites a generated.ts it did not write, and still reports", () => {
    const cwd = tempDir("rigline-cwd-");
    const theirs = "// Somebody's own generated file.\nexport const X = 1;\n";
    writeFileSync(join(cwd, "generated.ts"), theirs);

    const report = update({
      exts: [fixture()],
      payloadDir: payload(),
      dir: cwd,
      baselinePath: join(tempDir("rigline-home-"), "baseline.json"),
      codegen: true,
    });

    expect(readFileSync(join(cwd, "generated.ts"), "utf8")).toBe(theirs);
    expect(report.wrote.some((p) => p.endsWith("generated.ts"))).toBe(false);
    expect(report.versions[0]?.action).toBe("injected");
  });

  it.each([
    ["cut short", '{\n  "version": "2.1.1",\n  "vi'],
    ["not a scan", "[]\n"],
  ])("reads a recorded baseline %s as absent, and says so", (_what, text) => {
    const baselinePath = join(tempDir("rigline-home-"), "baseline.json");
    writeFileSync(baselinePath, text);
    const notes: string[] = [];

    expect(readBaseline(tempDir("rigline-cwd-"), baselinePath, (line) => notes.push(line))).toBe(
      null,
    );
    expect(notes).toEqual([
      expect.stringMatching(/^.*baseline\.json could not be read, so nothing was compared/),
    ]);
  });

  it("installs over a baseline.json cut short, notes it, and records a whole one", () => {
    const baselinePath = join(tempDir("rigline-home-"), "baseline.json");
    writeFileSync(baselinePath, '{"version": "2.1');

    const report = update({
      exts: [fixture()],
      payloadDir: payload(),
      dir: tempDir("rigline-cwd-"),
      baselinePath,
    });

    expect(report.configNotes.some((line) => line.includes("could not be read"))).toBe(true);
    expect(readBaseline(tempDir("rigline-cwd-"), baselinePath)?.kind).toBe("recorded");
  });

  it("reads one with a byte-order mark, which some editors add on save", () => {
    const cwd = tempDir("rigline-cwd-");
    const generated = generate(harvestAll(readBundles(fixture({ version: "2.1.9" }))));
    writeFileSync(join(cwd, "generated.ts"), `${String.fromCharCode(0xfeff)}${generated.source}`);
    expect(readBaseline(cwd, join(tempDir("rigline-home-"), "b.json"))?.kind).toBe("generated");
  });
});

/**
 * `~/.rigline/anchors.json` through the flow (D44).
 *
 * The unit tests next to the reader cover what an entry may say; what matters here is that the
 * merged table is the one the loader is given, and that every entry is named in the report with
 * what this version makes of it — an override applied is otherwise indistinguishable from an
 * override ignored.
 */
describe("the anchor override", () => {
  /** The pair `composer` names, which a fixture only honours when it is told to carry it. */
  const composer = ANCHORS.composer;

  it("reaches the tables the loader reads, not just the report about them", () => {
    const ext = fixture();
    anchorsFile({
      anchors: {
        composer: { module: "f00001", local: "local3", why: "the composer moved module" },
      },
    });
    update({
      exts: [ext],
      payloadDir: payload(),
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(home, "baseline.json"),
    });
    const runtime = readFileSync(join(ext, "webview", "rigline", "generated.js"), "utf8");
    expect(
      JSON.parse(runtime.slice(runtime.indexOf("{"), runtime.lastIndexOf("}") + 1)).anchors,
    ).toMatchObject({ composer: "local3_f00001" });
  });

  it("names every entry and what this version makes of it", () => {
    anchorsFile({
      anchors: {
        composer: { module: "f00001", local: "local3", why: "the composer moved module" },
        agentMap: {
          module: "f00002",
          local: "local4",
          kind: "singleton",
          description: "The agent-map button.",
          why: "not curated yet",
        },
        worktreePill: { module: "f99999", local: "nope", why: "a guess that does not land" },
      },
    });
    const report = check({
      exts: [fixture()],
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(home, "baseline.json"),
    });
    expect(report.versions[0]?.anchorOverrides).toEqual([
      { name: "composer", added: false, resolves: true, resolvedWithout: false, changes: true },
      { name: "agentMap", added: true, resolves: true, resolvedWithout: false, changes: true },
      {
        name: "worktreePill",
        added: false,
        resolves: false,
        resolvedWithout: false,
        changes: false,
      },
    ]);
    const text = formatFlow(report);
    expect(text).toContain("composer: repairs an anchor this version does not otherwise resolve");
    expect(text).toContain("agentMap: adds an anchor the table has not got, and it resolves here");
  });

  it("asks for a person when an override stops an anchor the version resolves without it", () => {
    const ext = fixture({ carry: composer });
    const clean = check({
      exts: [ext],
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(home, "baseline.json"),
    });
    expect(clean.versions[0]?.anchorsMissing).not.toContain("composer");

    anchorsFile({ anchors: { composer: { module: "f99999", why: "wrong module" } } });
    const report = check({
      exts: [ext],
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(home, "baseline.json"),
    });
    expect(report.versions[0]?.anchorOverrides).toEqual([
      { name: "composer", added: false, resolves: false, resolvedWithout: true, changes: true },
    ]);
    expect(report.attention.some((line) => line.includes("resolves it without the override"))).toBe(
      true,
    );
  });

  it("keeps itself out of the generated.ts the flow rewrites, which is a committed file", () => {
    const cwd = tempDir("rigline-cwd-");
    const ext = fixture({ carry: composer });
    writeFileSync(
      join(cwd, "generated.ts"),
      generate(harvestAll(readBundles(fixture({ version: "2.1.1" })))).source,
    );
    anchorsFile({ anchors: { composer: { module: "f99999", why: "a local repair" } } });
    update({
      exts: [ext],
      payloadDir: payload(),
      dir: cwd,
      baselinePath: join(home, "baseline.json"),
      codegen: true,
    });
    // The override made `composer` unresolvable on this machine, and the version report says so;
    // the committed record must still be the shipped table's answer, byte for byte, or the next
    // checkout disagrees with its own harvest for a reason nothing in the file could explain.
    expect(readFileSync(join(cwd, "generated.ts"), "utf8")).toBe(
      generate(harvestAll(readBundles(ext))).source,
    );
  });

  it("reports a file that will not parse, and installs anyway", () => {
    const ext = fixture();
    anchorsFile("{ not json");
    const report = update({
      exts: [ext],
      payloadDir: payload(),
      dir: tempDir("rigline-cwd-"),
      baselinePath: join(home, "baseline.json"),
    });
    expect(report.attention.some((line) => line.includes("is not valid JSON"))).toBe(true);
    expect(report.versions[0]?.action).toBe("injected");
    expect(readFileSync(join(ext, "webview", "index.js"), "utf8")).toContain("rigline/pre.js");
  });
});
