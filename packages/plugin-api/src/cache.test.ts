/**
 * Reading the panel's own prompt-cache record, and comparing the settings a cache was written
 * under with the live ones (D152). The record's shape is the panel's, in every corpus version from
 * 2.1.268; the host's harness tests read it off the real bundle.
 */

import { describe, expect, it } from "vitest";
import {
  type CacheSettings,
  changedSettings,
  panelCacheRecord,
  sameCache,
  UNKNOWN_CACHE,
} from "./cache.ts";

const T0 = Date.parse("2026-12-09T10:00:00.000Z");
const MIN = 60_000;

describe("panelCacheRecord", () => {
  it("lapses a lifetime after the anchor", () => {
    expect(
      panelCacheRecord({ messageId: "m1", anchorAt: T0, ttl: "1h", recacheTokens: 9000 }),
    ).toEqual({ messageId: "m1", expiresAt: T0 + 60 * MIN, ttl: "1h", compacted: false });
    expect(panelCacheRecord({ messageId: "m1", anchorAt: T0, ttl: "5m" })?.expiresAt).toBe(
      T0 + 5 * MIN,
    );
  });

  it("knows no lapse without both an anchor and a lifetime", () => {
    expect(panelCacheRecord({ messageId: "m1", anchorAt: T0 })).toMatchObject({
      expiresAt: null,
      ttl: null,
    });
    expect(panelCacheRecord({ messageId: "m1", ttl: "1h" })?.expiresAt).toBeNull();
    expect(panelCacheRecord({ anchorAt: T0, ttl: "2h" })?.expiresAt).toBeNull();
  });

  it("reads a compaction whether or not the lifetime is known", () => {
    expect(panelCacheRecord({ anchorAt: T0, ttl: "1h", compactedAt: T0 + MIN })?.compacted).toBe(
      true,
    );
    expect(panelCacheRecord({ compactedAt: T0 })).toMatchObject({ compacted: true, ttl: null });
  });

  it("is null where the panel holds no record", () => {
    expect(panelCacheRecord(undefined)).toBeNull();
    expect(panelCacheRecord("1h")).toBeNull();
  });
});

describe("changedSettings", () => {
  const written: CacheSettings = {
    model: "claude-opus-5-5",
    effort: "high",
    thinking: null,
    fastMode: "off",
  };

  it("names each setting that differs, in a fixed order", () => {
    expect(
      changedSettings(written, { ...written, fastMode: "on", model: "claude-sonnet-5-5" }),
    ).toEqual(["model", "fastMode"]);
    expect(changedSettings(written, { ...written, effort: "low" })).toEqual(["effort"]);
  });

  it("is empty again once the settings are switched back", () => {
    expect(changedSettings(written, { ...written })).toEqual([]);
  });

  it("claims nothing for a setting either side does not know", () => {
    expect(changedSettings(written, { ...written, effort: null })).toEqual([]);
    expect(changedSettings({ ...written, model: null }, { ...written, model: "x" })).toEqual([]);
  });

  it("counts the 1M suffix as part of the model, since it is there only where it matters", () => {
    const standard = { ...written, model: "claude-opus-4-6" };
    expect(changedSettings(standard, { ...standard, model: "claude-opus-4-6[1m]" })).toEqual([
      "model",
    ]);
  });
});

describe("sameCache", () => {
  it("compares every field, the changed settings in order", () => {
    const a = { ...UNKNOWN_CACHE, expiresAt: T0, ttl: "1h" as const };
    expect(sameCache(a, { ...a })).toBe(true);
    expect(sameCache(a, { ...a, changed: ["model"] })).toBe(false);
    expect(sameCache({ ...a, changed: ["model"] }, { ...a, changed: ["model"] })).toBe(true);
  });
});
