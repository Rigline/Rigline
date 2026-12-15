import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { injectedDir, injectsHere, installedIn } from "./scope.ts";

describe("injectsHere", () => {
  it("is true for VS Code's own extensions directory", () => {
    expect(injectsHere("/home/leo/.vscode/extensions", "/home/leo", "linux")).toBe(true);
    expect(injectsHere("/home/leo/.vscode/extensions/", "/home/leo", "linux")).toBe(true);
  });

  it("is false for another editor, a remote host or a custom directory", () => {
    expect(injectsHere("/home/leo/.cursor/extensions", "/home/leo", "linux")).toBe(false);
    expect(injectsHere("/home/leo/.vscode-server/extensions", "/home/leo", "linux")).toBe(false);
    expect(injectsHere("/opt/vscode/data/extensions", "/home/leo", "linux")).toBe(false);
  });

  it("ignores case on Windows, where VS Code may hand over a lower-case drive letter", () => {
    const home = "C:\\Users\\lione";
    expect(injectsHere("c:\\users\\lione\\.vscode\\extensions", home, "win32")).toBe(true);
    expect(injectsHere("c:\\users\\lione\\.cursor\\extensions", home, "win32")).toBe(false);
  });

  it("names the directory it compares against", () => {
    expect(injectedDir("/home/leo", "linux")).toBe("/home/leo/.vscode/extensions");
  });
});

describe("installedIn", () => {
  it("lists Claude Code's versions, and not one VS Code is part-way through deleting", () => {
    const root = mkdtempSync(join(tmpdir(), "rigline-scope-"));
    try {
      const whole = join(root, "anthropic.claude-code-2.1.340-win32-x64");
      mkdirSync(whole);
      mkdirSync(join(root, "anthropic.claude-code-2.1.339-win32-x64.265d6e21.vsctmp"));
      mkdirSync(join(root, "someoneelse.thing-9.9.9"));

      expect(installedIn(root)()).toEqual([whole]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("is nothing for a directory it cannot read", () => {
    expect(installedIn(join(tmpdir(), "rigline-no-such-directory"))()).toEqual([]);
  });
});
