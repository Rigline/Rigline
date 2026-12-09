/**
 * The version arithmetic behind `pnpm corpus:add` (D148): which installed directory to snapshot,
 * where the new version sits in the record, and whether a snapshot already on disk is that one.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import semver from "semver";

/**
 * The first file under `staged` that `existing` lacks or holds different bytes for, as a `/` path,
 * or null. Files only `existing` has are not compared.
 */
export function firstDifference(staged, existing, prefix = "") {
  for (const entry of readdirSync(join(staged, prefix), { withFileTypes: true })) {
    const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      const inner = firstDifference(staged, existing, path);
      if (inner !== null) return inner;
      continue;
    }
    let held;
    try {
      held = readFileSync(join(existing, path));
    } catch {
      return path;
    }
    if (!held.equals(readFileSync(join(staged, path)))) return path;
  }
  return null;
}

/** `versions` with `version` added, oldest first. */
export function withVersion(versions, version) {
  return [...versions, version].sort(semver.compare);
}

/** The newest version in `versions` older than `version`, or null. */
export function previousVersion(versions, version) {
  return (
    versions
      .filter((v) => semver.lt(v, version))
      .sort(semver.compare)
      .at(-1) ?? null
  );
}

/**
 * The installed directory to snapshot, with its version: the newest of `dirs` (oldest first), or
 * the one reporting `version`. `versionOf` throws on a directory VS Code is part-way through
 * deleting, which is passed over rather than stopping the choice.
 */
export function pickInstalled(dirs, version, versionOf) {
  const known = dirs.flatMap((dir) => {
    try {
      return [{ dir, version: versionOf(dir) }];
    } catch {
      return [];
    }
  });
  if (version === undefined) return known.at(-1) ?? null;
  return known.find((entry) => entry.version === version) ?? null;
}
