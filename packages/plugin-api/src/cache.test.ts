/**
 * Reading the prompt cache off the stream. None of these shapes is harvested: the records are the
 * CLI's, `usage` is the API's and `hostForwardedAt` the extension's, so these tests pin them, and the
 * rule is the panel's own (D152).
 */

import { describe, expect, it } from "vitest";
import {
  CACHE_TTL_MS,
  type CacheReading,
  type CacheState,
  cacheReading,
  cacheStateAt,
  EMPTY_CACHE_STATE,
  foldCache,
  loadedCacheReadings,
  promptCacheOf,
} from "./cache.ts";

const T0 = Date.parse("2026-12-09T10:00:00.000Z");
const MIN = 60_000;

const io = (message: unknown, hostForwardedAt?: number) => ({
  type: "io_message",
  channelId: "ch-1",
  done: false,
  message,
  ...(hostForwardedAt === undefined ? {} : { hostForwardedAt }),
});

const usage = (write1h = 0, write5m = 0, read = 0) => ({
  input_tokens: 3,
  cache_read_input_tokens: read,
  cache_creation_input_tokens: write1h + write5m,
  cache_creation: { ephemeral_1h_input_tokens: write1h, ephemeral_5m_input_tokens: write5m },
  output_tokens: 12,
});

const assistant = (id: string, u: unknown, extra: Record<string, unknown> = {}) => ({
  type: "assistant",
  message: { id, model: "claude-opus-5-5", usage: u, content: [] },
  parent_tool_use_id: null,
  ...extra,
});

const user = (extra: Record<string, unknown> = {}) => ({
  type: "user",
  message: { role: "user", content: "hi" },
  parent_tool_use_id: null,
  ...extra,
});

/** The time the reader is told it is, for a record the extension did not stamp. */
const NOW = T0 + 7 * 60 * MIN;

const received = (message: unknown) => cacheReading(message, NOW);

function fold(readings: readonly (CacheReading | null)[], from = EMPTY_CACHE_STATE): CacheState {
  return readings.reduce<CacheState>((s, r) => (r === null ? s : foldCache(s, r)), from);
}

describe("cacheReading", () => {
  it("reads a 1h write from an assistant record, at the envelope's forwarding time", () => {
    expect(received(io(assistant("m1", usage(5000)), T0))).toEqual({
      kind: "reply",
      messageId: "m1",
      at: T0,
      live: true,
      cached: true,
      ttl: "1h",
    });
  });

  it("reads a 5m write from a message_start", () => {
    const start = {
      type: "stream_event",
      event: { type: "message_start", message: { id: "m1", usage: usage(0, 800) } },
      parent_tool_use_id: null,
    };
    expect(received(io(start, T0))).toMatchObject({ kind: "reply", ttl: "5m" });
  });

  it("reads a pure cache read as cached, with no lifetime of its own", () => {
    expect(received(io(assistant("m1", usage(0, 0, 40_000)), T0))).toMatchObject({
      cached: true,
      ttl: null,
    });
  });

  it("skips a subagent's records, the CLI's synthetic ones, and usage with no input", () => {
    expect(received(io(assistant("m1", usage(5000), { parent_tool_use_id: "t1" }), T0))).toBe(null);
    const synthetic = assistant("m1", usage(5000));
    synthetic.message.model = "<synthetic>";
    expect(received(io(synthetic, T0))).toBe(null);
    expect(received(io(assistant("m1", { input_tokens: 0, output_tokens: 0 }), T0))).toBe(null);
  });

  it("reads a user record as a request, received when it was forwarded or, unstamped, now", () => {
    expect(received(io(user(), T0))).toEqual({ kind: "request", at: T0 });
    expect(received(io(user()))).toEqual({ kind: "request", at: NOW });
  });

  it("reads a compaction from the boundary and from the summary", () => {
    const boundary = { type: "system", subtype: "compact_boundary" };
    expect(received(io(boundary, T0))).toEqual({ kind: "compacted", at: T0 });
    const summary = user({ isCompactSummary: true, timestamp: new Date(T0 - 5).toISOString() });
    expect(received(io(summary, T0))).toEqual({ kind: "compacted", at: T0 - 5 });
  });

  it("reads nothing but an io_message", () => {
    expect(received({ type: "update_state", message: assistant("m1", usage(1)) })).toBe(null);
  });
});

describe("loadedCacheReadings", () => {
  it("reads a session load's records at their own timestamps, not live", () => {
    const at = (t: number) => ({ timestamp: new Date(t).toISOString() });
    const readings = loadedCacheReadings({
      type: "get_session_response",
      messages: [user(at(T0)), assistant("m1", usage(5000), at(T0 + 4000)), { type: "summary" }],
    });
    expect(readings).toEqual([
      { kind: "request", at: T0 },
      { kind: "reply", messageId: "m1", at: T0 + 4000, live: false, cached: true, ttl: "1h" },
    ]);
  });

  it("reads nothing from a load without messages", () => {
    expect(loadedCacheReadings({ type: "get_session_response" })).toEqual([]);
  });
});

describe("foldCache", () => {
  it("anchors at the request, not the reply, and lapses a lifetime later", () => {
    const state = fold([
      received(io(user(), T0)),
      received(io(assistant("m1", usage(5000)), T0 + 9000)),
    ]);
    expect(promptCacheOf(state)).toEqual({
      expiresAt: T0 + CACHE_TTL_MS["1h"],
      ttl: "1h",
      compacted: false,
    });
  });

  it("keeps the first anchor across a message's later records", () => {
    const state = fold([
      received(io(user(), T0)),
      received(io(assistant("m1", usage(5000)), T0 + 1000)),
      received(io(assistant("m1", usage(5000)), T0 + 30_000)),
    ]);
    expect(state.anchor).toBe(T0);
  });

  it("re-anchors on the next reply, at the tool result that asked for it", () => {
    const state = fold([
      received(io(user(), T0)),
      received(io(assistant("m1", usage(5000)), T0 + 1000)),
      received(io(user(), T0 + 20 * MIN)),
      received(io(assistant("m2", usage(0, 0, 9000)), T0 + 20 * MIN + 800)),
    ]);
    expect(promptCacheOf(state)).toMatchObject({ expiresAt: T0 + 80 * MIN, ttl: "1h" });
  });

  it("keeps the lifetime through a pure read, and loses it on a reply that cached nothing", () => {
    const read = fold([
      received(io(assistant("m1", usage(0, 700)), T0)),
      received(io(assistant("m2", usage(0, 0, 700)), T0 + MIN)),
    ]);
    expect(promptCacheOf(read)).toMatchObject({ expiresAt: T0 + 6 * MIN, ttl: "5m" });
    const uncached = foldCache(read, {
      kind: "reply",
      messageId: "m3",
      at: T0 + 2 * MIN,
      live: true,
      cached: false,
      ttl: null,
    });
    expect(promptCacheOf(uncached)).toEqual({ expiresAt: null, ttl: null, compacted: false });
  });

  it("is unknown before a reply that cached", () => {
    expect(promptCacheOf(fold([received(io(user(), T0))]))).toEqual({
      expiresAt: null,
      ttl: null,
      compacted: false,
    });
  });

  it("holds a compaction until the next live reply", () => {
    const compacted = fold([
      received(io(assistant("m1", usage(5000)), T0)),
      received(io({ type: "system", subtype: "compact_boundary" }, T0 + MIN)),
    ]);
    expect(promptCacheOf(compacted).compacted).toBe(true);
    const again = fold([received(io(assistant("m2", usage(9000)), T0 + 2 * MIN))], compacted);
    expect(promptCacheOf(again)).toMatchObject({ compacted: false, expiresAt: T0 + 62 * MIN });
  });

  it("clears a loaded compaction only for a reply written after it", () => {
    const at = (t: number) => ({ timestamp: new Date(t).toISOString() });
    const readings = loadedCacheReadings({
      messages: [
        assistant("m1", usage(5000), at(T0)),
        user({ isCompactSummary: true, ...at(T0 + MIN) }),
        assistant("m1", usage(5000), at(T0 + 30_000)),
      ],
    });
    expect(promptCacheOf(fold(readings)).compacted).toBe(true);
    const later = loadedCacheReadings({
      messages: [assistant("m2", usage(5000), at(T0 + 2 * MIN))],
    });
    expect(promptCacheOf(fold(later, fold(readings))).compacted).toBe(false);
  });
});

describe("cacheStateAt", () => {
  it("is the later of the anchor and the compaction, or null", () => {
    expect(cacheStateAt(EMPTY_CACHE_STATE)).toBe(null);
    expect(cacheStateAt({ ...EMPTY_CACHE_STATE, anchor: T0, compactedAt: T0 + 1 })).toBe(T0 + 1);
  });
});
