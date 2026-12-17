/**
 * The built bundle loads and activates.
 *
 * Every other test in this package drives the source modules, which means the *artefact* had no
 * coverage at all: the CommonJS output, the `main` path, the externalised `vscode` require, and
 * `activate` itself. That is m7's opening complaint — nothing had ever exercised the published
 * thing — repeated one layer along, and it cost a day of somebody's laptop.
 *
 * `vscode` is stubbed in a temporary directory rather than mocked in-process, because the thing
 * being tested is a `require` the bundler was asked to leave alone. A module mock would assert
 * that vitest can resolve a name; this asserts that Node can load the file VS Code will load.
 *
 * What it deliberately does *not* do is let activation run to completion. `activate` starts an
 * acquisition on purpose (it must not block the host), and that reaches npm and injects into this
 * machine's real extensions. So the editor stub reports no Claude Code, which is the one answer
 * that makes the sequence stop before it touches anything.
 */
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));
const BUNDLE = join(HERE, "..", "dist", "extension.cjs");
const MANIFEST = join(HERE, "..", "dist", "package.json");

const made: string[] = [];

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/**
 * A directory holding a copy of the bundle and a `vscode` Node can resolve.
 *
 * The copy is the point. `require("vscode")` resolves from the *requiring file's* directory, not
 * from the working directory, so a stub beside the repository's `dist/` would be found and a stub
 * beside the test would not — which is the same reason VS Code puts an extension in a directory of
 * its own rather than running it from wherever it was built.
 */
function stubbedHost(): string {
  // Under a home of its own, in VS Code's extensions directory, which is the one place the
  // companion does anything more than say it is in the wrong editor.
  const home = mkdtempSync(join(tmpdir(), "rigline-vsix-"));
  made.push(home);
  const dir = join(home, ".vscode", "extensions", "rigline.rigline-0.0.0-test");
  mkdirSync(join(dir, "node_modules", "vscode"), { recursive: true });
  writeFileSync(
    join(dir, "node_modules", "vscode", "index.js"),
    `const disposable = { dispose() {} };
     module.exports = {
       window: {
         createOutputChannel: () => ({ appendLine() {}, dispose() {} }),
         createStatusBarItem: () =>
           (module.exports.window.item = { show() {}, dispose() {}, text: "", tooltip: "" }),
         showWarningMessage: async () => undefined,
         showInformationMessage: async () => undefined,
         uriHandlers: [],
         registerUriHandler(h) { module.exports.window.uriHandlers.push(h); return disposable; },
       },
       workspace: { getConfiguration: () => ({ get: () => undefined }) },
       // Undefined: no Claude Code, so the acquisition stops before it reaches a registry.
       extensions: { getExtension: () => undefined, onDidChange: () => disposable },
       commands: {
         registered: [],
         registerCommand(id) { module.exports.commands.registered.push(id); return disposable; },
         executeCommand: async () => undefined,
       },
       StatusBarAlignment: { Right: 2 },
       ThemeColor: class {},
     };`,
  );
  copyFileSync(BUNDLE, join(dir, "extension.cjs"));
  return dir;
}

/** The copied bundle, absolute: `node -e` does not resolve a relative require from the cwd. */
const copied = (dir: string) => join(dir, "extension.cjs");

/** The child's environment, with the home `stubbedHost` made, or another. */
const homed = (dir: string, home = dirname(dirname(dirname(dir)))) => ({
  cwd: dir,
  encoding: "utf8" as const,
  env: { ...process.env, HOME: home, USERPROFILE: home },
});

const built = existsSync(BUNDLE) ? false : "packages/vscode is not built — run `pnpm build`";

describe("the packed extension", () => {
  it.skipIf(built)("loads under Node and exports what VS Code calls", () => {
    const dir = stubbedHost();
    const out = execFileSync(
      process.execPath,
      [
        "-e",
        `const m = require(${JSON.stringify(copied(dir))});
         process.stdout.write(Object.keys(m).sort().join(","));`,
      ],
      homed(dir),
    );
    expect(out).toBe("activate,deactivate");
  });

  it.skipIf(built)("activates without throwing, and registers what it must dispose", () => {
    const dir = stubbedHost();
    const out = execFileSync(
      process.execPath,
      [
        "-e",
        `const m = require(${JSON.stringify(copied(dir))});
         const ctx = { subscriptions: [], extension: { packageJSON: { version: "0.0.0-test" }, extensionUri: { fsPath: ${JSON.stringify(dir)} } } };
         m.activate(ctx);
         m.deactivate();
         process.stdout.write(String(ctx.subscriptions.length));
         process.exit(0);`,
      ],
      homed(dir),
    );
    // The output channel, the status item, the watcher, the reload, show-output and show-plugins
    // commands and the URI handler: everything that outlives activation and would otherwise leak a
    // timer or a stale binding into the host.
    expect(Number(out)).toBe(7);
  });

  // A handler that is registered but ignores what it should not answer, without reaching for an
  // engine: a Save link is the one path it takes (D93).
  it.skipIf(built)("registers a URI handler that ignores a path it does not answer", () => {
    const dir = stubbedHost();
    const out = execFileSync(
      process.execPath,
      [
        "-e",
        `const vscode = require("vscode");
         const m = require(${JSON.stringify(copied(dir))});
         m.activate({ subscriptions: [], extension: { packageJSON: { version: "0.0.0-test" }, extensionUri: { fsPath: ${JSON.stringify(dir)} } } });
         const [handler] = vscode.window.uriHandlers;
         handler.handleUri({ path: "/elsewhere", query: "p=x" });
         process.stdout.write(String(vscode.window.uriHandlers.length));
         process.exit(0);`,
      ],
      homed(dir),
    );
    expect(out).toBe("1");
  });

  // A status item whose command does not exist is a click that does nothing and says nothing,
  // which is the whole of the offer's fallback path gone silently (D82), or a *needs you* that
  // cannot say why.
  it.skipIf(built)("registers the commands its status item points at", () => {
    const dir = stubbedHost();
    const out = execFileSync(
      process.execPath,
      [
        "-e",
        `const vscode = require("vscode");
         const m = require(${JSON.stringify(copied(dir))});
         m.activate({ subscriptions: [], extension: { packageJSON: { version: "0.0.0-test" }, extensionUri: { fsPath: ${JSON.stringify(dir)} } } });
         process.stdout.write(vscode.commands.registered.join(","));
         process.exit(0);`,
      ],
      homed(dir),
    );
    expect(out).toBe("rigline.reload,rigline.showOutput,rigline.showPlugins");
  });

  // Anywhere else it would inject VS Code's Claude Code and report green over a panel it never
  // touched, so it says where it is and stops.
  it.skipIf(built)(
    "says it is not in this editor, and does nothing else, outside VS Code's",
    () => {
      const dir = stubbedHost();
      const elsewhere = mkdtempSync(join(tmpdir(), "rigline-home-"));
      made.push(elsewhere);
      const out = execFileSync(
        process.execPath,
        [
          "-e",
          `const vscode = require("vscode");
         const m = require(${JSON.stringify(copied(dir))});
         const ctx = { subscriptions: [], extension: { packageJSON: { version: "0.0.0-test" }, extensionUri: { fsPath: ${JSON.stringify(dir)} } } };
         m.activate(ctx);
         process.stdout.write(JSON.stringify({
           text: vscode.window.item.text,
           commands: vscode.commands.registered,
           handlers: vscode.window.uriHandlers.length,
           subscriptions: ctx.subscriptions.length,
         }));
         process.exit(0);`,
        ],
        homed(dir, elsewhere),
      );
      expect(JSON.parse(out)).toEqual({
        text: "$(circle-outline) Rigline: not in this editor",
        commands: ["rigline.showPlugins"],
        handlers: 0,
        subscriptions: 3,
      });
    },
  );

  it.skipIf(built)("declares a manifest VS Code will actually run", () => {
    const manifest = JSON.parse(
      execFileSync("node", ["-p", `JSON.stringify(require(${JSON.stringify(MANIFEST)}))`], {
        encoding: "utf8",
      }),
    );
    expect(manifest.main).toBe("./extension.cjs");
    // An editor older than the types would load code calling an API it lacks (D112).
    const own = JSON.parse(readFileSync(join(HERE, "..", "package.json"), "utf8"));
    expect(manifest.engines?.vscode).toBe(`^${own.devDependencies["@types/vscode"]}`);
    // The floor a Node the companion finds is held to, which is the wrapper's it bundles (M2).
    const wrapper = JSON.parse(readFileSync(join(HERE, "..", "..", "cli", "package.json"), "utf8"));
    expect(manifest.engines?.node).toBe(wrapper.engines.node);
    expect(manifest.activationEvents).toContain("onStartupFinished");
    // What `install` reads to decide that this companion answers a Save link (D93).
    expect(manifest.activationEvents).toContain("onUri");
    // Undeclared means disabled in an untrusted workspace, listed and silent, which is the least
    // debuggable failure this extension can have.
    expect(manifest.capabilities?.untrustedWorkspaces?.supported).toBe(false);
    // Contributed, unlike the reload command: nothing else surfaces the plugin list without a
    // terminal, so the palette is the one place it has to be findable (8c).
    expect(manifest.contributes?.commands).toContainEqual({
      command: "rigline.showPlugins",
      title: "Rigline: Show Plugins",
    });
    // Synced, a path would reach a machine where it names nothing: a checkout's (D94), or a Mac's
    // Node on a Windows machine, which would then read *no Node*.
    for (const setting of ["rigline.enginePath", "rigline.nodePath"]) {
      expect(manifest.contributes?.configuration?.properties?.[setting]?.scope).toBe("machine");
    }
    // Off for everyone else, and set once for every profile and machine of whoever wants it (D153).
    expect(
      manifest.contributes?.configuration?.properties?.["rigline.maintainerAlerts"],
    ).toMatchObject({ type: "boolean", default: false, scope: "application" });
  });
});
