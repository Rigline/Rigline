import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { firstDifference, pickInstalled, previousVersion, withVersion } from "./corpus.mjs";

describe("firstDifference", () => {
  const roots = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });
  /** A directory holding `files`, by `/` path. */
  const tree = (files) => {
    const root = mkdtempSync(join(tmpdir(), "rigline-corpus-"));
    roots.push(root);
    for (const [path, body] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), body);
    }
    return root;
  };
  const SNAPSHOT = {
    "extension.js": "host",
    "webview/index.js": "app",
    "webview/fonts/a.woff": "f",
  };

  it("is null for the same bytes, whatever else the snapshot holds beside them", () => {
    const existing = tree({ ...SNAPSHOT, "notes/framed-posts.md": "raw reads" });
    expect(firstDifference(tree(SNAPSHOT), existing)).toBeNull();
  });

  it("names a file that differs or is missing, nested ones included", () => {
    const staged = tree(SNAPSHOT);
    expect(firstDifference(staged, tree({ ...SNAPSHOT, "webview/fonts/a.woff": "g" }))).toBe(
      "webview/fonts/a.woff",
    );
    expect(
      firstDifference(staged, tree({ "extension.js": "host", "webview/index.js": "app" })),
    ).toBe("webview/fonts/a.woff");
  });
});

describe("withVersion", () => {
  it("orders by semver, not by string", () => {
    expect(withVersion(["2.1.99", "2.1.300"], "2.1.100")).toEqual(["2.1.99", "2.1.100", "2.1.300"]);
  });
});

describe("previousVersion", () => {
  it("is the newest older version, wherever the new one lands", () => {
    expect(previousVersion(["2.1.289", "2.1.300", "2.1.301"], "2.1.310")).toBe("2.1.301");
    expect(previousVersion(["2.1.289", "2.1.300", "2.1.301"], "2.1.290")).toBe("2.1.289");
  });

  it("is null below the oldest", () => {
    expect(previousVersion(["2.1.289"], "2.1.268")).toBeNull();
  });
});

describe("pickInstalled", () => {
  const versionOf = (dir) => {
    if (dir === "husk") throw new Error("no package.json");
    return dir.slice(1);
  };

  it("takes the newest by default, past a husk", () => {
    expect(pickInstalled(["v2.1.300", "v2.1.310", "husk"], undefined, versionOf)).toEqual({
      dir: "v2.1.310",
      version: "2.1.310",
    });
  });

  it("takes the named version, or nothing when it is not installed", () => {
    expect(pickInstalled(["v2.1.300", "v2.1.310"], "2.1.300", versionOf)?.dir).toBe("v2.1.300");
    expect(pickInstalled(["v2.1.300"], "2.1.299", versionOf)).toBeNull();
  });
});
