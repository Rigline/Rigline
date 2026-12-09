/**
 * When the panel's session's prompt cache lapses, derived once for every plugin that asks (D152).
 *
 * The panel's own rule over the main conversation's records: live ones on the panel's channel
 * (`channel.ts`), and a session load's, which replace what is held, since the panel loads only its
 * own session and the transcript on disk is the whole account of it. Tapped on first use, as the
 * other services are.
 */
import {
  type CacheState,
  cacheReading,
  EMPTY_CACHE_STATE,
  foldCache,
  loadedCacheReadings,
  type PromptCache,
  promptCacheOf,
  UNKNOWN_CACHE,
} from "@rigline/plugin-api/internal";
import type { Bus } from "./bridge.ts";
import { followChannel } from "./channel.ts";

export interface CacheStats {
  readonly replies: number;
  readonly loads: number;
}

export interface CacheService {
  /** Call `handler` now with the current cache and again on every change. Returns the removal. */
  subscribe(handler: (cache: PromptCache) => void): () => void;
  readonly current: PromptCache;
  readonly stats: CacheStats;
}

export function createCacheService(bus: Bus): CacheService {
  const handlers = new Set<(cache: PromptCache) => void>();
  let tapped = false;
  let followed = false;
  let state: CacheState = EMPTY_CACHE_STATE;
  let cache = UNKNOWN_CACHE;
  let replies = 0;
  let loads = 0;

  function publish(): void {
    const next = promptCacheOf(state);
    if (
      next.expiresAt === cache.expiresAt &&
      next.ttl === cache.ttl &&
      next.compacted === cache.compacted
    ) {
      return;
    }
    cache = next;
    // A copy: a handler may unsubscribe itself, which is what being disabled does.
    for (const handler of [...handlers]) handler(next);
  }

  function tap(): void {
    if (tapped) return;
    tapped = true;
    followChannel(bus, {
      start(_channel, resumed) {
        // The first channel a page follows is the session it loaded, however it was launched.
        if (followed && !resumed) state = EMPTY_CACHE_STATE;
        followed = true;
        publish();
      },
      record(payload) {
        const reading = cacheReading(payload, Date.now());
        if (reading === null) return;
        if (reading.kind === "reply") replies++;
        state = foldCache(state, reading);
        publish();
      },
    });
    bus.on("get_session_response", (payload) => {
      loads++;
      state = loadedCacheReadings(payload).reduce(foldCache, EMPTY_CACHE_STATE);
      publish();
    });
  }

  return {
    subscribe(handler) {
      tap();
      handlers.add(handler);
      handler(cache);
      return () => void handlers.delete(handler);
    },
    get current() {
      return cache;
    },
    get stats(): CacheStats {
      return { replies, loads };
    },
  };
}
