/**
 * When the prompt cache lapses, read off the conversation stream by the panel's own rule
 * (decisions.md, D152).
 *
 * Pure: what one `io_message` or session load says about the cache, and the rule that folds those
 * readings into a lifetime. The host's cache service follows the channel and holds the state.
 */

/** How long a cache entry lives after the request that wrote or read it. */
export type CacheTtl = "5m" | "1h";

export const CACHE_TTL_MS: Readonly<Record<CacheTtl, number>> = Object.freeze({
  "5m": 5 * 60_000,
  "1h": 60 * 60_000,
});

/** The prompt cache the main conversation's last request left. */
export interface PromptCache {
  /**
   * When it lapses, in epoch milliseconds on the extension host's clock, or null before a reply
   * that read or wrote it. Whether that has passed is the reader's comparison with `Date.now()`.
   */
  readonly expiresAt: number | null;
  /** Its lifetime, as the last request that wrote it chose; null while `expiresAt` is. */
  readonly ttl: CacheTtl | null;
  /** From a compaction to the next reply, since the cache does not hold the compacted conversation. */
  readonly compacted: boolean;
}

export const UNKNOWN_CACHE: PromptCache = Object.freeze({
  expiresAt: null,
  ttl: null,
  compacted: false,
});

/**
 * What one record says. `at` is when it was received where it was live, and its own `timestamp`
 * where it came in a session load; `live` says which.
 */
export type CacheReading =
  | {
      readonly kind: "reply";
      readonly messageId: string | null;
      readonly at: number | null;
      readonly live: boolean;
      /** Whether its request read or wrote cache at all. */
      readonly cached: boolean;
      /** The lifetime it wrote at, or null where it wrote nothing. */
      readonly ttl: CacheTtl | null;
    }
  | { readonly kind: "request"; readonly at: number }
  | { readonly kind: "compacted"; readonly at: number };

/** The state the readings fold into, which `promptCacheOf` reads. */
export interface CacheState {
  readonly messageId: string | null;
  readonly anchor: number | null;
  readonly ttl: CacheTtl | null;
  /** The latest request since the last new reply began. */
  readonly requestAt: number | null;
  readonly compactedAt: number | null;
}

export const EMPTY_CACHE_STATE: CacheState = Object.freeze({
  messageId: null,
  anchor: null,
  ttl: null,
  requestAt: null,
  compactedAt: null,
});

/** The CLI's stand-in model for a message it wrote itself. */
const SYNTHETIC_MODEL = "<synthetic>";

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function timeOf(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : at;
}

/** A reply's usage, or null where it states none or its request sent no input. */
function replyOf(
  usage: unknown,
  messageId: string | null,
  at: number | null,
  live: boolean,
): CacheReading | null {
  const u = asRecord(usage);
  if (u === null) return null;
  const read = count(u.cache_read_input_tokens);
  const written = count(u.cache_creation_input_tokens);
  if (count(u.input_tokens) + read + written === 0) return null;
  const creation = asRecord(u.cache_creation);
  const ttl: CacheTtl | null =
    count(creation?.ephemeral_1h_input_tokens) > 0
      ? "1h"
      : count(creation?.ephemeral_5m_input_tokens) > 0
        ? "5m"
        : null;
  return { kind: "reply", messageId, at, live, cached: read + written > 0, ttl };
}

/** What one main-conversation CLI record says, stamped `at`. */
function recordReading(
  record: Record<string, unknown>,
  at: number | null,
  live: boolean,
): CacheReading | null {
  if (text(record.parent_tool_use_id) !== null) return null;

  if (record.type === "stream_event") {
    const event = asRecord(record.event);
    if (event?.type !== "message_start") return null;
    const started = asRecord(event.message);
    return replyOf(started?.usage, text(started?.id), at, live);
  }
  if (record.type === "assistant") {
    const message = asRecord(record.message);
    if (text(message?.model) === SYNTHETIC_MODEL) return null;
    return replyOf(message?.usage, text(message?.id), at, live);
  }
  if (record.type === "user") {
    if (record.isCompactSummary === true) {
      const summarised = timeOf(record.timestamp) ?? at;
      return summarised === null ? null : { kind: "compacted", at: summarised };
    }
    return at === null ? null : { kind: "request", at };
  }
  if (record.type === "system" && record.subtype === "compact_boundary") {
    return at === null ? null : { kind: "compacted", at };
  }
  return null;
}

/**
 * What one live `io_message` says about the cache, or null. Received when the extension host
 * forwarded it, or at `now` before versions stamped that, as the panel times it.
 */
export function cacheReading(message: unknown, now: number): CacheReading | null {
  const envelope = asRecord(message);
  if (envelope?.type !== "io_message") return null;
  const record = asRecord(envelope.message);
  if (record === null) return null;
  const forwarded = envelope.hostForwardedAt;
  const at = typeof forwarded === "number" && Number.isFinite(forwarded) ? forwarded : now;
  return recordReading(record, at, true);
}

/** What a session load's records say, in order, each at its own `timestamp`. */
export function loadedCacheReadings(response: unknown): CacheReading[] {
  const messages = asRecord(response)?.messages;
  if (!Array.isArray(messages)) return [];
  const readings: CacheReading[] = [];
  for (const entry of messages) {
    const record = asRecord(entry);
    const reading = record === null ? null : recordReading(record, timeOf(record.timestamp), false);
    if (reading !== null) readings.push(reading);
  }
  return readings;
}

/** The state after `reading`, by the panel's own rule. */
export function foldCache(state: CacheState, reading: CacheReading): CacheState {
  switch (reading.kind) {
    case "request":
      return { ...state, requestAt: Math.max(state.requestAt ?? reading.at, reading.at) };
    case "compacted":
      return { ...state, compactedAt: reading.at };
    case "reply": {
      const same = reading.messageId !== null && reading.messageId === state.messageId;
      const sent =
        state.requestAt !== null && (reading.at === null || state.requestAt <= reading.at)
          ? state.requestAt
          : reading.at;
      const anchor = same && state.anchor !== null ? state.anchor : sent;
      const newer =
        reading.live ||
        (reading.at !== null && state.compactedAt !== null && reading.at > state.compactedAt);
      return {
        messageId: reading.messageId,
        anchor,
        ttl: reading.cached ? (reading.ttl ?? state.ttl) : null,
        requestAt: same ? state.requestAt : null,
        compactedAt: same || !newer ? state.compactedAt : null,
      };
    }
  }
}

/** The latest moment `state` rests on, for telling an older account of the session from a newer. */
export function cacheStateAt(state: CacheState): number | null {
  const times = [state.anchor, state.compactedAt].filter((t): t is number => t !== null);
  return times.length === 0 ? null : Math.max(...times);
}

export function promptCacheOf(state: CacheState): PromptCache {
  const known = state.anchor !== null && state.ttl !== null;
  return {
    expiresAt: known ? state.anchor + CACHE_TTL_MS[state.ttl] : null,
    ttl: known ? state.ttl : null,
    compacted: state.compactedAt !== null,
  };
}
