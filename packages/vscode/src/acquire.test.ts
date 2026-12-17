/**
 * The acquisition sequence, with no VS Code and no processes.
 *
 * What these hold is the part 8a's live read cannot: that every failure is a *result* rather than a
 * rejected promise, because a throw out of an activation handler is invisible to the user and so is
 * precisely the silent failure this milestone exists to remove (P8).
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { stubEditor } from "../test/editor.ts";
import {
  type AcquireOptions,
  ALERTS_SETTING,
  acquireAndInject,
  ENGINE_FAILURE_KEY,
  LABEL,
  marked,
  reported,
  saveLayout,
  saveSettings,
  showPlugins,
} from "./acquire.ts";
import type { Probe } from "./node.ts";
import type { Stamps } from "./watch.ts";

// Absolute on whichever platform runs this. A Windows path is merely relative on Linux, and
// `findNode` drops a relative PATH entry by design — so Windows paths here assert nothing in CI.
const abs = (...parts: string[]) => join(process.platform === "win32" ? "C:\\" : "/", ...parts);

const NODE_DIR = abs("Program Files", "nodejs");
const NODE = join(NODE_DIR, process.platform === "win32" ? "node.exe" : "node");

const CLAUDE_DIR = abs("ext", "anthropic.claude-code-2.1.278");

/** Claude Code present by default: the tests below are about acquisition, not about its absence. */
function editor(settings: Record<string, string> = {}, claudeCode: string | null = CLAUDE_DIR) {
  return stubEditor({
    setting: (key) => settings[key],
    extensionPath: () => claudeCode ?? undefined,
  });
}

const STEADY: Stamps = { bundle: "100:1", host: "200:1", manifest: "10:1" };

/**
 * A run that wants no reload: this host started over a directory the install did not have to
 * change. Spread into every case below that is about acquisition rather than about the offer.
 */
const QUIET = {
  reason: { kind: "start", path: CLAUDE_DIR } as const,
  stamps: () => STEADY,
};

/** Spread where a case builds its own options rather than taking `QUIET` whole. */
const runner = (a: ReturnType<typeof acquisition>) => ({ runEngine: a.runEngine, probe: a.probe });

const ENTRY = abs("home", ".rigline", "engine", "bin.js");

/**
 * The wrapper's half, and the runner beside it.
 *
 * `runEngine` is separate from the acquisition because the companion pipes the engine's output
 * into its own channel rather than inheriting stdio, which is what makes the report readable when
 * the engine wants a person.
 */
function acquisition(
  over: Partial<AcquireOptions["acquisition"]> = {},
  run: { code?: number; lines?: readonly string[]; onRun?: () => void; probe?: Probe } = {},
) {
  const calls: string[][] = [];
  const entries: string[] = [];
  const nodes: string[] = [];
  const acquiring: string[] = [];
  const base: AcquireOptions["acquisition"] = {
    updateEngine: async () => {
      acquiring.push("update");
      return { outcome: "current" };
    },
    ensureEngine: async () => {
      acquiring.push("ensure");
      return { version: "1.0.0-alpha.7", entry: ENTRY };
    },
    ...over,
  };
  const runEngine: AcquireOptions["runEngine"] = async (node, entry, argv, onLine) => {
    calls.push([...argv]);
    entries.push(entry);
    nodes.push(node);
    run.onRun?.();
    for (const line of run.lines ?? []) onLine(line);
    return run.code ?? 0;
  };
  // A Node that is what it was found as, and new enough.
  const probe: Probe = run.probe ?? (async (path) => JSON.stringify([path, "26.0.0"]));
  return { acquisition: base, calls, entries, nodes, acquiring, runEngine, probe };
}

describe("acquireAndInject", () => {
  it("finds a Node, updates, injects, and ends green", async () => {
    const e = editor();
    const a = acquisition();
    const result = await acquireAndInject({
      editor: e.editor,
      acquisition: a.acquisition,
      ...runner(a),
      ...QUIET,
      version: "1.0.0-alpha.6",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });

    expect(result).toEqual({
      kind: "injected",
      engine: "1.0.0-alpha.7",
      reload: null,
      runner: { nodePath: NODE, entry: ENTRY },
    });
    expect(a.acquiring).toEqual(["update", "ensure"]);
    expect(a.calls).toEqual([["install", "--companion"]]);
    expect(e.statuses.at(-1)).toMatchObject({ health: "ok", text: "Rigline" });
  });

  it("wants a person when the wrapper refuses a new major, not green on the old engine (D99)", async () => {
    const e = editor();
    const a = acquisition({
      updateEngine: async () => ({
        outcome: "failed",
        to: "3.0.0",
        reason: "rigline 2.x cannot run engine 3.x",
      }),
    });
    const result = await acquireAndInject({
      editor: e.editor,
      acquisition: a.acquisition,
      ...runner(a),
      ...QUIET,
      version: "2.0.0",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });

    expect(result.kind).toBe("attention");
    expect(e.statuses.at(-1)).toMatchObject({ health: "attention", text: "Rigline: needs you" });
    expect(e.statuses.at(-1)?.tooltip).toContain("then `rigline install`");
  });

  it("hands the wrapper the Node it found and the companion's lock label (D80)", async () => {
    const e = editor();
    const seen: { nodePath: string; nodeVersion: string; label: string }[] = [];
    const a = acquisition({
      updateEngine: async (options) => {
        seen.push(options);
        return { outcome: "current" };
      },
      ensureEngine: async (options) => {
        seen.push(options);
        return { version: "1.0.0-alpha.7", entry: ENTRY };
      },
    });

    await acquireAndInject({
      editor: e.editor,
      acquisition: a.acquisition,
      ...runner(a),
      ...QUIET,
      version: "1.0.0-alpha.6",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });

    // The version travels with them, and that is not cosmetic. The wrapper's own default reads
    // `../package.json` beside its module, which bundling rewrites to the extensions directory —
    // so a companion that let it default would throw ENOENT on the first run of every install.
    expect(seen).toEqual([
      { nodePath: NODE, nodeVersion: "26.0.0", label: LABEL, version: "1.0.0-alpha.6" },
      { nodePath: NODE, nodeVersion: "26.0.0", label: LABEL, version: "1.0.0-alpha.6" },
    ]);
  });

  it("answers rather than throwing when there is no Node, and says how to repair it", async () => {
    const e = editor();
    const a = acquisition();
    const result = await acquireAndInject({
      editor: e.editor,
      acquisition: a.acquisition,
      ...runner(a),
      ...QUIET,
      version: "1.0.0-alpha.6",
      exists: () => false,
      env: { PATH: abs("nothing") },
    });

    expect(result.kind).toBe("no-node");
    expect(e.statuses.at(-1)?.health).toBe("attention");
    expect(a.calls).toEqual([]);
  });

  it("carries on with the engine it has when the update was refused (D80)", async () => {
    // What a contended lock looks like from here: `update` reports rather than throws, and giving
    // up would mean one user's terminal command costs the other window its injection.
    const e = editor();
    const a = acquisition({
      updateEngine: async () => ({
        outcome: "failed",
        reason: "rigline update (pid 4) has been working under Rigline's home",
      }),
    });

    const result = await acquireAndInject({
      editor: e.editor,
      acquisition: a.acquisition,
      ...runner(a),
      ...QUIET,
      version: "1.0.0-alpha.6",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });

    expect(result).toMatchObject({ kind: "injected", engine: "1.0.0-alpha.7", reload: null });
    expect(a.calls).toEqual([["install", "--companion"]]);
    expect(e.lines.join("\n")).toMatch(/pid 4/);
  });

  describe("an engine update that keeps failing (D145)", () => {
    const NPM =
      "installing @rigline/core@2.0.1 into ~/.rigline/engine failed (npm exited 1).\n" +
      "npm error notarget No matching version found for @rigline/plugin-api@2.0.1.";

    /** The runs, in order, each answered by the update given, on one profile's state. */
    async function runs(
      ...updates: Awaited<ReturnType<AcquireOptions["acquisition"]["updateEngine"]>>[]
    ) {
      const e = editor();
      const results = [];
      for (const update of updates) {
        const a = acquisition({ updateEngine: async () => update });
        results.push(
          await acquireAndInject({
            editor: e.editor,
            acquisition: a.acquisition,
            ...runner(a),
            ...QUIET,
            version: "2.0.0",
            exists: (p) => p === NODE,
            env: { PATH: NODE_DIR },
          }),
        );
      }
      return { e, kinds: results.map((r) => r.kind) };
    }

    const failed = { outcome: "failed", to: "2.0.1", reason: NPM } as const;

    it("stays green the first time, and wants a person when the same version fails again", async () => {
      const { e, kinds } = await runs(failed, failed);
      expect(kinds).toEqual(["injected", "attention"]);
      expect(e.statuses.at(-1)).toMatchObject({ health: "attention", text: "Rigline: needs you" });
      expect(e.statuses.at(-1)?.tooltip).toBe(
        "Rigline's engine has failed to move to 2.0.1 twice: installing @rigline/core@2.0.1 into " +
          "~/.rigline/engine failed (npm exited 1). The Rigline output has the rest.",
      );
    });

    it("counts neither a held lock nor a registry it could not reach", async () => {
      const locked = { ...failed, by: "lock" } as const;
      const unreached = { outcome: "failed", reason: "getaddrinfo ENOTFOUND" } as const;
      expect((await runs(locked, locked)).kinds).toEqual(["injected", "injected"]);
      expect((await runs(unreached, unreached)).kinds).toEqual(["injected", "injected"]);
    });

    it("forgets a failure once an update succeeds, and starts counting again", async () => {
      const { e, kinds } = await runs(failed, { outcome: "current" }, failed);
      expect(kinds).toEqual(["injected", "injected", "injected"]);
      expect(e.statuses.at(-1)).toMatchObject({ health: "ok" });
    });

    it("counts a different version as a first failure", async () => {
      const next = { ...failed, to: "2.0.2" } as const;
      expect((await runs(failed, next)).kinds).toEqual(["injected", "injected"]);
    });
  });

  it("wants a person when the new engine needs a newer Node, and runs the one it has (D116)", async () => {
    const reason =
      "@rigline/core 1.3.0 needs Node 24.0.0 or newer, and /usr/bin/node is Node 22.12.0. " +
      "Install a newer Node to move to it.";
    const e = editor();
    const a = acquisition({
      updateEngine: async () => ({ outcome: "withheld", to: "1.3.0", reason, by: "node" }),
    });

    const result = await acquireAndInject({
      editor: e.editor,
      acquisition: a.acquisition,
      ...runner(a),
      ...QUIET,
      version: "1.2.0",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });

    expect(result.kind).toBe("attention");
    expect(a.calls).toEqual([["install", "--companion"]]);
    expect(e.lines).toContain(`engine update withheld: ${reason}`);
    expect(e.statuses.at(-1)).toMatchObject({ health: "attention", text: "Rigline: needs you" });
    expect(e.statuses.at(-1)?.tooltip).toBe(
      `${reason} Set \`rigline.nodePath\` to it if it is not first on PATH, then reload the window.`,
    );
  });

  it("stays green over a release only too young, saying why in the output (D48)", async () => {
    const e = editor();
    const a = acquisition({
      updateEngine: async () => ({
        outcome: "withheld",
        to: "1.3.0",
        reason: "@rigline/core@1.3.0 was published 40 minutes ago",
        by: "age",
      }),
    });

    const result = await acquireAndInject({
      editor: e.editor,
      acquisition: a.acquisition,
      ...runner(a),
      ...QUIET,
      version: "1.2.0",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });

    expect(result.kind).toBe("injected");
    expect(e.lines).toContain(
      "engine update withheld: @rigline/core@1.3.0 was published 40 minutes ago",
    );
    expect(e.statuses.at(-1)).toMatchObject({ health: "ok", text: "Rigline" });
  });

  it("reports a non-zero install rather than claiming success", async () => {
    const e = editor();
    const a = acquisition({}, { code: 1 });

    const result = await acquireAndInject({
      editor: e.editor,
      acquisition: a.acquisition,
      ...runner(a),
      ...QUIET,
      version: "1.0.0-alpha.6",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });

    expect(result.kind).toBe("attention");
    expect(e.statuses.at(-1)?.health).toBe("attention");
  });

  // The engine exits non-zero whenever somebody is wanted, which is not the same as having done
  // nothing — and reading the code alone meant the one case the window-reload offer exists for was
  // the one case that could never reach it.
  it("still works out the reload when the engine wants a person", async () => {
    const seen = stubEditor({
      extensionPath: () => CLAUDE_DIR,
      extensionActive: () => true,
    });
    let after = false;
    const a = acquisition(
      {},
      {
        code: 1,
        onRun: () => {
          after = true;
        },
      },
    );

    const result = await acquireAndInject({
      editor: seen.editor,
      acquisition: a.acquisition,
      ...runner(a),
      reason: { kind: "start", path: CLAUDE_DIR },
      stamps: () => (after ? { ...STEADY, host: "200:2" } : STEADY),
      version: "1.0.0-alpha.9",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });

    expect(result).toMatchObject({ kind: "attention", reload: "window" });
    // The person outranks the prompt: the status says who is wanted, not what to reload.
    expect(seen.statuses.at(-1)?.health).toBe("attention");
  });

  // The bug this exists for: the engine ran with inherited stdio, which in the extension host is a
  // stream VS Code keeps no log of. Every word it said was dropped — including on the runs where
  // the status bar then told somebody to go and read it (P8).
  it("puts every line the engine wrote into the output channel", async () => {
    const e = editor();
    const a = acquisition(
      {},
      { code: 1, lines: ["2.1.278: refreshed", "Needs you:", "  - a moved anchor"] },
    );

    const result = await acquireAndInject({
      editor: e.editor,
      acquisition: a.acquisition,
      ...runner(a),
      ...QUIET,
      version: "1.0.0-alpha.9",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });

    expect(e.lines).toContain("Needs you:");
    expect(e.lines).toContain("  - a moved anchor");
    expect(result.kind).toBe("attention");
    // And the tooltip says it too, where it said to go and read the output (M8).
    expect(e.statuses.at(-1)?.tooltip).toBe("a moved anchor");
  });

  it("says why in the tooltip when a restore is holding Rigline out (D111)", async () => {
    const held =
      "nothing injected: `rigline restore` took Rigline out at 2026-09-01 10:00, and it stays " +
      "out until you run `rigline install`";
    const e = editor();
    const a = acquisition({}, { code: 1, lines: [`rigline: ${held}`] });

    await acquireAndInject({
      editor: e.editor,
      acquisition: a.acquisition,
      ...runner(a),
      ...QUIET,
      version: "1.0.0-alpha.13",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });

    expect(e.statuses.at(-1)).toMatchObject({ text: "Rigline: needs you", tooltip: held });
  });

  it("lists several reasons, at most five, and says when the engine gave none", async () => {
    const seven = ["Needs you:", ...[1, 2, 3, 4, 5, 6, 7].map((n) => `  - reason ${n}`)];
    const many = editor();
    const a = acquisition({}, { code: 1, lines: seven });
    await acquireAndInject({
      editor: many.editor,
      acquisition: a.acquisition,
      ...runner(a),
      ...QUIET,
      version: "1.0.0-alpha.13",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });
    expect(many.statuses.at(-1)?.tooltip).toBe(
      "- reason 1\n- reason 2\n- reason 3\n- reason 4\n- reason 5\n- and 2 more",
    );

    const silent = editor();
    const b = acquisition({}, { code: 3 });
    await acquireAndInject({
      editor: silent.editor,
      acquisition: b.acquisition,
      ...runner(b),
      ...QUIET,
      version: "1.0.0-alpha.13",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });
    // A crash is Rigline's bug, so it claims nobody (D153).
    expect(silent.statuses.at(-1)).toEqual({
      health: "attention",
      text: "Rigline: failed",
      tooltip: "The engine exited 3 without saying why.",
    });
  });

  describe("what waits on a release (D153)", () => {
    const GAP = '2.1.350: "worktree" loads without one of its optional dependencies — a host patch';
    const UNREAD = "2.1.400 was not injected: Rigline cannot read this version of Claude Code";
    const WAITING = ["2.1.350: refreshed", "", "Waiting on a release:", `  - ${GAP}`];
    const BEHIND = ["Waiting on a release:", `  - ${UNREAD}`];
    const MINE = ["", "Needs you:", "  - config.yaml has a typo"];

    /** One run over an engine that said this, with `rigline.maintainerAlerts` as given. */
    async function run(
      lines: readonly string[],
      code: number,
      over: {
        readonly alerts?: boolean;
        readonly reason?: AcquireOptions["reason"];
        readonly update?: AcquireOptions["acquisition"]["updateEngine"];
        readonly memory?: readonly [string, unknown];
      } = {},
    ) {
      const e = stubEditor({
        extensionPath: () => CLAUDE_DIR,
        flag: (key) => key === ALERTS_SETTING && over.alerts === true,
      });
      if (over.memory !== undefined) e.memory.set(...over.memory);
      const a = acquisition(over.update === undefined ? {} : { updateEngine: over.update }, {
        code,
        lines,
      });
      const result = await acquireAndInject({
        editor: e.editor,
        acquisition: a.acquisition,
        ...runner(a),
        ...QUIET,
        ...(over.reason === undefined ? {} : { reason: over.reason }),
        version: "2.4.0",
        exists: (p) => p === NODE,
        env: { PATH: NODE_DIR },
      });
      return { kind: result.kind, status: e.statuses.at(-1), lines: e.lines };
    }

    it("stays green over it, saying where it is listed", async () => {
      const { kind, status, lines } = await run(WAITING, 0);
      expect(kind).toBe("injected");
      expect(status).toEqual({
        health: "ok",
        text: "Rigline",
        tooltip:
          "Injected by engine 1.0.0-alpha.7\n\nThe Rigline output lists what waits on a release.",
      });
      expect(lines).toContain(`  - ${GAP}`);
    });

    it("stays ready to restart over it too", async () => {
      const { status } = await run(WAITING, 0, {
        reason: { kind: "moved", arriving: [CLAUDE_DIR] },
      });
      expect(status).toMatchObject({ health: "ready", text: "Rigline: ready to restart" });
    });

    it("needs you for it with maintainerAlerts on", async () => {
      const { kind, status } = await run(WAITING, 0, { alerts: true });
      expect(kind).toBe("attention");
      expect(status).toEqual({ health: "attention", text: "Rigline: needs you", tooltip: GAP });
    });

    it("leaves it out of the tooltip when something else needs you, unless it is on", async () => {
      const off = await run([...WAITING, ...MINE], 1);
      expect(off.status).toMatchObject({
        text: "Rigline: needs you",
        tooltip: "config.yaml has a typo",
      });
      const on = await run([...WAITING, ...MINE], 1, { alerts: true });
      expect(on.status?.tooltip).toBe(`- config.yaml has a typo\n- ${GAP}`);
    });

    it("waits for an update, never green, when a version was left without Rigline", async () => {
      const off = await run(BEHIND, 1);
      expect(off.kind).toBe("behind");
      expect(off.status).toMatchObject({ health: "idle", text: "Rigline: waiting for an update" });
      const on = await run(BEHIND, 1, { alerts: true });
      expect(on.status).toEqual({
        health: "attention",
        text: "Rigline: needs you",
        tooltip: UNREAD,
      });
    });

    it("needs you instead when the update it would wait for keeps failing (D145)", async () => {
      const { status } = await run(BEHIND, 1, {
        update: async () => ({ outcome: "failed", to: "2.5.0", reason: "npm exited 1" }),
        memory: [ENGINE_FAILURE_KEY, "2.5.0"],
      });
      expect(status).toMatchObject({ health: "attention", text: "Rigline: needs you" });
      expect(status?.tooltip).toContain("failed to move to 2.5.0 twice");
    });
  });

  it("offers nothing when the engine refused and moved nothing", async () => {
    const seen = stubEditor({
      extensionPath: () => CLAUDE_DIR,
      extensionActive: () => true,
    });
    const a = acquisition({}, { code: 1 });

    const result = await acquireAndInject({
      editor: seen.editor,
      acquisition: a.acquisition,
      ...runner(a),
      reason: { kind: "start", path: CLAUDE_DIR },
      stamps: () => STEADY,
      version: "1.0.0-alpha.9",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });

    expect(result).toMatchObject({ kind: "attention", reload: null });
  });

  it("turns a throw from the wrapper into a result, because activation swallows a rejection", async () => {
    const e = editor();
    const a = acquisition({
      ensureEngine: async () => {
        throw new Error("npm exited 1");
      },
    });

    const result = await acquireAndInject({
      editor: e.editor,
      acquisition: a.acquisition,
      ...runner(a),
      ...QUIET,
      version: "1.0.0-alpha.6",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });

    expect(result).toEqual({ kind: "failed", message: "npm exited 1" });
    expect(e.statuses.at(-1)?.health).toBe("attention");
  });

  it("takes the setting over PATH, which is the macOS repair", async () => {
    const chosen = abs("opt", "homebrew", "bin", "node");
    const e = editor({ nodePath: chosen });
    const a = acquisition();
    await acquireAndInject({
      editor: e.editor,
      acquisition: a.acquisition,
      ...runner(a),
      ...QUIET,
      version: "1.0.0-alpha.6",
      exists: (p) => p === chosen,
      env: {},
    });
    expect(e.lines[0]).toContain(chosen);
  });

  it("runs the Node behind a shim, and hands the wrapper that one to pair npm with (M2)", async () => {
    const shimDir = abs("home", ".volta", "bin");
    const shim = join(shimDir, "node");
    const real = abs("home", ".volta", "tools", "image", "node", "22.12.0", "bin", "node");
    const e = editor();
    const seen: string[] = [];
    const a = acquisition(
      {
        updateEngine: async (options) => {
          seen.push(options.nodePath);
          return { outcome: "current" };
        },
        ensureEngine: async (options) => {
          seen.push(options.nodePath);
          return { version: "1.0.0-alpha.7", entry: ENTRY };
        },
      },
      { probe: async () => JSON.stringify([real, "22.12.0"]) },
    );

    const result = await acquireAndInject({
      editor: e.editor,
      acquisition: a.acquisition,
      ...runner(a),
      ...QUIET,
      version: "1.0.0-alpha.13",
      exists: (p) => p === shim,
      env: { PATH: shimDir },
    });

    expect(result).toMatchObject({ kind: "injected", runner: { nodePath: real } });
    expect(seen).toEqual([real, real]);
    expect(a.nodes).toEqual([real]);
    expect(e.lines[0]).toBe(`Node: ${real}, 22.12.0 (found by PATH as ${shim})`);
  });

  it("refuses a Node below the floor by name, and runs nothing with it (M2)", async () => {
    const e = editor();
    const a = acquisition({}, { probe: async (path) => JSON.stringify([path, "20.15.1"]) });

    const result = await acquireAndInject({
      editor: e.editor,
      acquisition: a.acquisition,
      ...runner(a),
      ...QUIET,
      belowFloor: (running) => (running.startsWith("20.") ? "22.12.0" : null),
      version: "1.0.0-alpha.13",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });

    expect(result.kind).toBe("no-node");
    expect(a.acquiring).toEqual([]);
    expect(a.calls).toEqual([]);
    expect(e.statuses.at(-1)).toMatchObject({ health: "attention", text: "Rigline: Node too old" });
    expect(e.statuses.at(-1)?.tooltip).toBe(
      `Rigline needs Node 22.12.0 or newer, and ${NODE} (from PATH) is Node 20.15.1. ` +
        "Set `rigline.nodePath` to a Node executable, then reload the window.",
    );
  });

  it("says which Node it could not run, rather than failing inside npm (M2)", async () => {
    const e = editor();
    const a = acquisition(
      {},
      {
        probe: async () => {
          throw new Error("spawn EACCES");
        },
      },
    );

    const result = await acquireAndInject({
      editor: e.editor,
      acquisition: a.acquisition,
      ...runner(a),
      ...QUIET,
      version: "1.0.0-alpha.13",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });

    expect(result.kind).toBe("no-node");
    expect(a.acquiring).toEqual([]);
    expect(e.statuses.at(-1)).toMatchObject({ health: "attention", text: "Rigline: no Node" });
    expect(e.statuses.at(-1)?.tooltip).toContain(`${NODE} (from PATH)`);
    expect(e.statuses.at(-1)?.tooltip).toContain("spawn EACCES");
  });

  it("does not report success when there is nothing to inject into", async () => {
    // `vscode-setup` run before Claude Code was installed. An engine that answers that with 0 painted
    // a green badge over an absent feature, which is the failure P8 exists against.
    const e = editor({}, null);
    const a = acquisition();
    const result = await acquireAndInject({
      editor: e.editor,
      acquisition: a.acquisition,
      ...runner(a),
      ...QUIET,
      version: "1.0.0-alpha.8",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });

    expect(result).toMatchObject({ kind: "waiting", engine: "1.0.0-alpha.7" });
    expect(e.statuses.at(-1)).toMatchObject({ health: "idle", text: "Rigline: no Claude Code" });
  });

  it("notices that the install moved the bundle under a live extension (D82)", async () => {
    const e = editor();
    // Active, and the bundle grew across the run: the panel in front of the user is unpatched.
    const moved = stubEditor({
      extensionPath: () => CLAUDE_DIR,
      extensionActive: () => true,
      log: e.editor.log,
    });
    let after = false;
    const a = acquisition(
      {},
      {
        onRun: () => {
          after = true;
        },
      },
    );

    const result = await acquireAndInject({
      editor: moved.editor,
      acquisition: a.acquisition,
      ...runner(a),
      reason: { kind: "start", path: CLAUDE_DIR },
      stamps: () => (after ? { ...STEADY, bundle: "140:2" } : STEADY),
      version: "1.0.0-alpha.9",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });

    expect(result).toMatchObject({ kind: "injected", engine: "1.0.0-alpha.7", reload: "webviews" });
  });

  it("says nothing about a reload after a move, whatever the install changed", async () => {
    const e = editor();
    let after = false;
    const a = acquisition(
      {},
      {
        onRun: () => {
          after = true;
        },
      },
    );

    const result = await acquireAndInject({
      editor: e.editor,
      acquisition: a.acquisition,
      ...runner(a),
      reason: { kind: "moved", arriving: [CLAUDE_DIR] },
      stamps: () => (after ? { ...STEADY, bundle: "140:2", host: "200:2" } : STEADY),
      version: "1.0.0-alpha.9",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });

    expect(result).toMatchObject({ kind: "injected", engine: "1.0.0-alpha.7", reload: null });
  });

  it("marks a version newly patched in the background as ready, not plain ok", async () => {
    const e = editor();
    const a = acquisition();

    await acquireAndInject({
      editor: e.editor,
      acquisition: a.acquisition,
      ...runner(a),
      reason: { kind: "moved", arriving: [CLAUDE_DIR] },
      stamps: () => STEADY,
      version: "1.0.0-alpha.9",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });

    expect(e.statuses.at(-1)).toMatchObject({ health: "ready", text: "Rigline: ready to restart" });
  });
});

describe("an engine named by rigline.enginePath (D94)", () => {
  const DEV_ENTRY = abs("dev", "rigline", "packages", "core", "dist", "engine", "bin.js");
  const withDev = (p: string) => p === NODE || p === DEV_ENTRY;

  it("spawns the entry it names, and never reaches acquisition", async () => {
    const e = editor({ enginePath: DEV_ENTRY });
    const a = acquisition();
    const result = await acquireAndInject({
      editor: e.editor,
      acquisition: a.acquisition,
      ...runner(a),
      ...QUIET,
      version: "1.0.0-alpha.10",
      exists: withDev,
      env: { PATH: NODE_DIR },
    });

    expect(result).toMatchObject({ kind: "injected", engine: DEV_ENTRY, reload: null });
    expect(a.acquiring).toEqual([]);
    expect(a.entries).toEqual([DEV_ENTRY]);
    expect(e.lines.join("\n")).toContain(`engine: ${DEV_ENTRY}`);
  });

  it("fails naming the setting when the entry is not there, and runs nothing else", async () => {
    const e = editor({ enginePath: DEV_ENTRY });
    const a = acquisition();
    const result = await acquireAndInject({
      editor: e.editor,
      acquisition: a.acquisition,
      ...runner(a),
      ...QUIET,
      version: "1.0.0-alpha.10",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });

    expect(result).toMatchObject({
      kind: "failed",
      message: expect.stringContaining("rigline.enginePath"),
    });
    expect(a.acquiring).toEqual([]);
    expect(a.calls).toEqual([]);
    expect(e.statuses.at(-1)?.health).toBe("attention");
  });

  it("runs Show Plugins and a Save through it too", async () => {
    const e = editor({ enginePath: DEV_ENTRY });
    const a = acquisition();
    const common = {
      editor: e.editor,
      ensureEngine: a.acquisition.ensureEngine,
      runEngine: a.runEngine,
      probe: a.probe,
      version: "1.0.0-alpha.10",
      exists: withDev,
      env: { PATH: NODE_DIR },
    };
    await showPlugins(common);
    await saveLayout({ ...common, payload: "eyJ2IjoxfQ" });

    expect(a.acquiring).toEqual([]);
    expect(a.entries).toEqual([DEV_ENTRY, DEV_ENTRY]);
  });

  it("marks a status line while it is set, and leaves one alone otherwise", () => {
    expect(marked("Rigline", "Injected", DEV_ENTRY)).toEqual({
      text: "Rigline (dev)",
      tooltip: `Injected\n\nEngine: ${DEV_ENTRY}, from \`rigline.enginePath\``,
    });
    expect(marked("Rigline: needs you", "Read the output", undefined)).toEqual({
      text: "Rigline: needs you",
      tooltip: "Read the output",
    });
  });
});

describe("reported", () => {
  it("reads the items under each of the report's headings, and nothing above them", () => {
    const report = [
      "2.1.283: refreshed, 4 plugins",
      "  - a line that only looks like an item",
      "",
      "Reload the window to pick it up.",
      "",
      "Waiting on a release:",
      "  - 2.1.283: the anchor table does not resolve composer",
      "",
      "Needs you:",
      "  - config.yaml has a key this Rigline does not read: plugns",
      '  - 2.1.283 refuses "clock": it needs the anchor footerSpacer,',
      "    which moved",
    ];
    expect(reported(report)).toEqual({
      needs: [
        "config.yaml has a key this Rigline does not read: plugns",
        '2.1.283 refuses "clock": it needs the anchor footerSpacer, which moved',
      ],
      waiting: ["2.1.283: the anchor table does not resolve composer"],
    });
  });

  it("reads the refusal the engine ended on, and not a wait that wears the same prefix", () => {
    const lines = [
      "rigline: waiting for rigline install (pid 4) to finish injecting",
      "rigline: no Claude Code extension is installed",
      "",
    ];
    expect(reported(lines).needs).toEqual(["no Claude Code extension is installed"]);
    expect(reported(lines.slice(0, 1).concat("2.1.283: current")).needs).toEqual([]);
  });

  it("reads nothing from a report that wants nobody", () => {
    expect(reported(["2.1.283: current", "", "nothing moved since 2.1.282"])).toEqual({
      needs: [],
      waiting: [],
    });
  });
});

describe("showPlugins", () => {
  it("finds a Node, resolves the engine, and pipes list into the output channel", async () => {
    const e = editor();
    const a = acquisition(
      {},
      { lines: ["session-id — this checkout", "time-marks — this checkout"] },
    );

    await showPlugins({
      editor: e.editor,
      ensureEngine: a.acquisition.ensureEngine,
      runEngine: a.runEngine,
      probe: a.probe,
      version: "1.0.0-alpha.6",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });

    expect(a.calls).toEqual([["list"]]);
    expect(e.lines).toContain("session-id — this checkout");
    expect(e.lines).toContain("time-marks — this checkout");
    // A one-off command's own failure is not the watcher's health.
    expect(e.statuses).toEqual([]);
  });

  it("never reaches ensureEngine or spawns anything when there is no Node", async () => {
    const e = editor();
    const a = acquisition();

    await showPlugins({
      editor: e.editor,
      ensureEngine: a.acquisition.ensureEngine,
      runEngine: a.runEngine,
      probe: a.probe,
      version: "1.0.0-alpha.6",
      exists: () => false,
      env: { PATH: abs("nothing") },
    });

    expect(a.calls).toEqual([]);
    expect(e.asked).toHaveLength(1);
    expect(e.asked[0]).toMatchObject({ level: "warn" });
  });

  it("answers rather than throwing when the engine cannot be resolved", async () => {
    const e = editor();
    const a = acquisition({
      ensureEngine: async () => {
        throw new Error("the engine in ~/.rigline/engine is 1.0.0-alpha.5 and refuses");
      },
    });

    await showPlugins({
      editor: e.editor,
      ensureEngine: a.acquisition.ensureEngine,
      runEngine: a.runEngine,
      probe: a.probe,
      version: "1.0.0-alpha.6",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });

    expect(a.calls).toEqual([]);
    expect(e.lines).toContain("the engine in ~/.rigline/engine is 1.0.0-alpha.5 and refuses");
    expect(e.asked).toHaveLength(1);
  });

  it("never calls updateEngine: a viewing command has no business reaching npm", async () => {
    const e = editor();
    let updateCalled = false;
    const a = acquisition({
      updateEngine: async () => {
        updateCalled = true;
        return { outcome: "current" };
      },
    });

    await showPlugins({
      editor: e.editor,
      ensureEngine: a.acquisition.ensureEngine,
      runEngine: a.runEngine,
      probe: a.probe,
      version: "1.0.0-alpha.6",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });

    expect(updateCalled).toBe(false);
  });

  it("runs the Node behind a shim too (M2)", async () => {
    const real = abs("opt", "homebrew", "Cellar", "node", "26.10.0_1", "bin", "node");
    const e = editor();
    const a = acquisition({}, { probe: async () => JSON.stringify([real, "26.10.0"]) });

    await showPlugins({
      editor: e.editor,
      ensureEngine: a.acquisition.ensureEngine,
      runEngine: a.runEngine,
      probe: a.probe,
      version: "1.0.0-alpha.13",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
    });

    expect(a.nodes).toEqual([real]);
  });
});

describe("saveLayout", () => {
  const PAYLOAD = "eyJ2IjoxfQ";

  async function save(lines: readonly string[], code = 0) {
    const e = editor();
    const a = acquisition({}, { lines, code });
    await saveLayout({
      editor: e.editor,
      ensureEngine: a.acquisition.ensureEngine,
      runEngine: a.runEngine,
      probe: a.probe,
      version: "1.0.0-alpha.11",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
      payload: PAYLOAD,
    });
    return { e, a };
  }

  it("hands the engine the payload unread and says the outcome it printed first", async () => {
    const { e, a } = await save([
      "saved the panel's layout to /home/.rigline/config.yaml",
      "",
      "2.1.280: refreshed",
    ]);
    expect(a.calls).toEqual([["layout", "save", PAYLOAD]]);
    expect(e.asked).toEqual([
      {
        level: "info",
        message: "Saved the panel's layout to /home/.rigline/config.yaml",
        actions: [],
      },
    ]);
    expect(e.lines).toContain("2.1.280: refreshed");
  });

  it("warns when the save overwrote a change, even though the install after it wants a person", async () => {
    const { e } = await save(
      ["saved the panel's layout to /c.yaml, over a change made since the panel loaded"],
      1,
    );
    expect(e.asked[0]).toMatchObject({
      level: "warn",
      message: expect.stringContaining("over a change"),
    });
  });

  it("finishes while its notification is still unanswered, so the next save is not held up", async () => {
    const a = acquisition({}, { lines: ["saved the panel's layout to /c.yaml"], code: 0 });
    const e = stubEditor({ ask: () => new Promise(() => {}) });
    let finished = false;
    const saving = saveLayout({
      editor: e.editor,
      ensureEngine: a.acquisition.ensureEngine,
      runEngine: a.runEngine,
      probe: a.probe,
      version: "1.0.0-alpha.11",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
      payload: PAYLOAD,
    }).then(() => {
      finished = true;
    });
    await Promise.race([saving, new Promise((r) => setTimeout(r, 200))]);
    expect(finished).toBe(true);
  });

  it("warns with the engine's reason when it refuses", async () => {
    const { e } = await save(
      ["rigline: not saved: the Save link's token is not this machine's; reload the panel"],
      1,
    );
    expect(e.asked).toEqual([
      {
        level: "warn",
        message:
          "The layout was not saved: the Save link's token is not this machine's; reload the panel",
        actions: [],
      },
    ]);
  });

  it("never spawns anything without a Node, and never updates the engine", async () => {
    const e = editor();
    let updateCalled = false;
    const a = acquisition({
      updateEngine: async () => {
        updateCalled = true;
        return { outcome: "current" };
      },
    });
    await saveLayout({
      editor: e.editor,
      ensureEngine: a.acquisition.ensureEngine,
      runEngine: a.runEngine,
      probe: a.probe,
      version: "1.0.0-alpha.11",
      exists: () => false,
      env: { PATH: abs("nothing") },
      payload: PAYLOAD,
    });
    expect(a.calls).toEqual([]);
    expect(updateCalled).toBe(false);
    expect(e.asked[0]).toMatchObject({ level: "warn" });
  });
});

describe("saveSettings", () => {
  const PAYLOAD = "eyJ2IjoxfQ";

  async function save(lines: readonly string[], code = 0) {
    const e = editor();
    const a = acquisition({}, { lines, code });
    await saveSettings({
      editor: e.editor,
      ensureEngine: a.acquisition.ensureEngine,
      runEngine: a.runEngine,
      probe: a.probe,
      version: "1.0.0-alpha.11",
      exists: (p) => p === NODE,
      env: { PATH: NODE_DIR },
      payload: PAYLOAD,
    });
    return { e, a };
  }

  it("runs the settings verb, not the layout's, and says the outcome it printed first", async () => {
    const { e, a } = await save([
      "saved the panel's settings to /home/.rigline/config.yaml",
      "",
      "2.1.280: refreshed",
    ]);
    expect(a.calls).toEqual([["settings", "save", PAYLOAD]]);
    expect(e.asked).toEqual([
      {
        level: "info",
        message: "Saved the panel's settings to /home/.rigline/config.yaml",
        actions: [],
      },
    ]);
  });

  it("warns when a section was skipped, which the outcome line carries", async () => {
    const { e } = await save([
      `saved the panel's settings to /c.yaml; skipped "gone": no plugin of that name is installed`,
      "",
      "2.1.280: refreshed",
    ]);
    // The warning has to survive the re-injection's report following it, so the rule reads the
    // outcome and never what came after.
    expect(e.asked[0]).toMatchObject({
      level: "warn",
      message: expect.stringContaining("skipped"),
    });
  });

  it("warns with the engine's reason when nothing it was given was installed", async () => {
    const { e } = await save(["rigline: not saved: no plugin named gone is installed"], 1);
    expect(e.asked).toEqual([
      {
        level: "warn",
        message: "The settings were not saved: no plugin named gone is installed",
        actions: [],
      },
    ]);
  });
});
