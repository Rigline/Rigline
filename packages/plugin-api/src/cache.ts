/**
 * When the prompt cache lapses, as the panel's own record says, and whether the settings have moved
 * since it was written (decisions.md, D152).
 *
 * Pure: what the panel's `promptCacheRecord` says, and the comparison of two sets of settings. The
 * host's cache service finds the panel's session and holds the state.
 */

/** How long a cache entry lives after the request that wrote or read it. */
export type CacheTtl = "5m" | "1h";

export const CACHE_TTL_MS: Readonly<Record<CacheTtl, number>> = Object.freeze({
  "5m": 5 * 60_000,
  "1h": 60 * 60_000,
});

/** A setting whose change makes the next request miss the cache. */
export type CacheSetting = "model" | "effort" | "thinking" | "fastMode";

/** The prompt cache the main conversation's last request left. */
export interface PromptCache {
  /**
   * When it lapses, in epoch milliseconds on this window's clock, or null before a reply that read
   * or wrote it. Whether that has passed is the reader's comparison with `Date.now()`.
   */
  readonly expiresAt: number | null;
  /** Its lifetime, as the last request that wrote it chose; null while `expiresAt` is. */
  readonly ttl: CacheTtl | null;
  /** From a compaction to the next reply, since the cache does not hold the compacted conversation. */
  readonly compacted: boolean;
  /**
   * The settings that differ from those the cache was written under, so the next request will not
   * read it. Empty while they match, which they do again on switching back.
   */
  readonly changed: readonly CacheSetting[];
}

export const UNKNOWN_CACHE: PromptCache = Object.freeze({
  expiresAt: null,
  ttl: null,
  compacted: false,
  changed: Object.freeze([]),
});

/** The settings a request is sent with, each null where the panel does not say. */
export interface CacheSettings {
  /** The resolved model id, suffix and all: `[1m]` is part of the id only where it matters. */
  readonly model: string | null;
  /** Where the model takes effort. */
  readonly effort: string | null;
  /** Where the model takes a thinking level instead. */
  readonly thinking: string | null;
  readonly fastMode: string | null;
}

/** The panel's record, as far as it states a cache: its reply, and when the cache lapses. */
export interface PanelCacheRecord {
  readonly messageId: string | null;
  readonly expiresAt: number | null;
  readonly ttl: CacheTtl | null;
  readonly compacted: boolean;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function time(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function ttlOf(value: unknown): CacheTtl | null {
  return value === "5m" || value === "1h" ? value : null;
}

/** What the panel's `promptCacheRecord` value says, or null where it holds none. */
export function panelCacheRecord(value: unknown): PanelCacheRecord | null {
  const record = asRecord(value);
  if (record === null) return null;
  const anchor = time(record.anchorAt);
  const ttl = ttlOf(record.ttl);
  const known = anchor !== null && ttl !== null;
  return {
    messageId: typeof record.messageId === "string" ? record.messageId : null,
    expiresAt: known ? anchor + CACHE_TTL_MS[ttl] : null,
    ttl: known ? ttl : null,
    compacted: time(record.compactedAt) !== null,
  };
}

const SETTINGS: readonly CacheSetting[] = ["model", "effort", "thinking", "fastMode"];

/** Each setting known on both sides and different, in a fixed order. */
export function changedSettings(written: CacheSettings, live: CacheSettings): CacheSetting[] {
  return SETTINGS.filter((s) => written[s] !== null && live[s] !== null && written[s] !== live[s]);
}

export function sameCache(a: PromptCache, b: PromptCache): boolean {
  return (
    a.expiresAt === b.expiresAt &&
    a.ttl === b.ttl &&
    a.compacted === b.compacted &&
    a.changed.length === b.changed.length &&
    a.changed.every((s, i) => s === b.changed[i])
  );
}
