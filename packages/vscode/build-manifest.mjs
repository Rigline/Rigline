/**
 * The extension manifest, written rather than maintained.
 *
 * A VS Code extension's identity lives in fields a pnpm workspace cannot carry: `name` must be
 * unqualified, and `rigline` is already this workspace's CLI. So the package here stays
 * `@rigline/vscode` and private, and what `vsce` packages is `dist/`, whose manifest this writes.
 *
 * Every field that exists in two places is derived from the one that owns it — the version from the
 * workspace manifest, the description from the same — because a second copy of a version is a
 * second thing that can be wrong, which is the argument ci.md already makes about releases.
 */
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, "dist");
const own = JSON.parse(readFileSync(join(here, "package.json"), "utf8"));
const wrapper = JSON.parse(readFileSync(join(here, "..", "cli", "package.json"), "utf8"));

const manifest = {
  name: "rigline",
  displayName: "Rigline",
  description: own.description,
  version: own.version,
  publisher: "rigline",
  license: "MIT",
  repository: { type: "git", url: "git+https://github.com/Rigline/Rigline.git" },
  // The API the types check, which vsce would demand if it saw the devDependency (D112). And the
  // wrapper's Node floor, which the companion holds a Node it finds to; vsce and VS Code read only
  // `vscode`.
  engines: {
    vscode: `^${own.devDependencies["@types/vscode"]}`,
    node: wrapper.engines.node,
  },
  categories: ["Other"],
  // Declared because *not* declaring it is a decision too, and a worse one: VS Code disables an
  // extension that says nothing here in an untrusted workspace, listing it all the while, so the
  // symptom is an extension that is installed, enabled, compatible and silent. Claude Code says the
  // same thing about itself, which settles the question — there is nothing for the companion to do
  // in a workspace the extension it patches will not run in either.
  capabilities: {
    untrustedWorkspaces: {
      supported: false,
      description: "Rigline runs npm and patches the installed Claude Code extension.",
    },
  },
  // Not an activation on the Claude Code extension itself: the companion must run when that
  // extension is *replaced*, which is exactly when nothing of it is activating (D80). `onUri`, so a
  // Save link clicked before startup finishes still reaches the handler, and so `install` can tell
  // this companion answers one (D93).
  activationEvents: ["onStartupFinished", "onUri"],
  main: "./extension.cjs",
  // One file plus what vsce always takes. Said explicitly so the packager stops guessing, and so a
  // stray file in dist/ cannot find its way into a VSIX by being there.
  files: ["extension.cjs", "README.md", "LICENSE"],
  contributes: {
    commands: [{ command: "rigline.showPlugins", title: "Rigline: Show Plugins" }],
    configuration: {
      title: "Rigline",
      properties: {
        // Machine scope, as `enginePath` has: a path synced from another machine names nothing here.
        "rigline.nodePath": {
          type: "string",
          default: "",
          scope: "machine",
          markdownDescription:
            "Absolute path to a Node executable for running npm and the Rigline engine. " +
            "Leave blank to search `PATH`. Needed where a GUI-launched VS Code does not inherit " +
            "a login shell's `PATH`, which is common on macOS.",
        },
        // Machine scope, so Settings Sync leaves behind a path that means nothing elsewhere (D94).
        "rigline.enginePath": {
          type: "string",
          default: "",
          scope: "machine",
          markdownDescription:
            "For developing Rigline. An engine entry to run in place of the one Rigline installs, " +
            "and never updated: `packages/core/dist/engine/bin.js` in a checkout, whose " +
            "`rigline install` prints the line to set. Leave blank to run the released engine.",
        },
        // Application scope: set once, it holds in every profile and syncs to every machine (D153).
        "rigline.maintainerAlerts": {
          type: "boolean",
          default: false,
          scope: "application",
          markdownDescription:
            "For maintaining Rigline. The status item also says *needs you* for what only a " +
            "release can fix, such as a bundled plugin a new Claude Code version breaks. The " +
            "Rigline output lists those either way.",
        },
      },
    },
  },
};

writeFileSync(join(dist, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);

for (const name of ["README.md", "LICENSE"]) {
  const from = existsSync(join(here, name)) ? join(here, name) : join(here, "..", "..", name);
  if (existsSync(from)) copyFileSync(from, join(dist, name));
}

console.log(`wrote the extension manifest for ${manifest.name} ${manifest.version}`);
