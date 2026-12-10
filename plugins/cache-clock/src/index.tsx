/**
 * Minutes until the session's prompt cache lapses: a clock in the composer footer, red once it has,
 * or once a setting has moved so that the next request will not read it. The figures are the
 * host's (D152); this draws them, and hides Claude Code's own indicator while this one is on the
 * page.
 */
import {
  type CacheSetting,
  definePlugin,
  type PluginContext,
  type PromptCache,
  type Store,
  storeFrom,
} from "@rigline/plugin-api";
import { Pill, useStore } from "@rigline/plugin-api/ui";
import { type ReactNode, useEffect, useState } from "react";

const MINUTE = 60_000;

/** On our clock while it is rendered, which is what Claude Code's is hidden by. */
const CLOCK_CLASS = "rigline-cache-clock";

const EXPIRED_COLOUR = "var(--app-error-foreground, var(--vscode-errorForeground, #f14c4c))";

const UNKNOWN: PromptCache = { expiresAt: null, ttl: null, compacted: false, changed: [] };

const SETTING_NAMES: Readonly<Record<CacheSetting, string>> = {
  model: "model",
  effort: "effort",
  thinking: "thinking level",
  fastMode: "fast mode",
};

/** `changed` is warm, but a setting has moved, so the next request will not read the cache. */
export type ClockState = "unknown" | "warm" | "changed" | "cold";

export function clockState(cache: PromptCache, now: number): ClockState {
  if (cache.compacted) return "cold";
  if (cache.expiresAt === null) return "unknown";
  if (cache.expiresAt <= now) return "cold";
  return cache.changed.length > 0 ? "changed" : "warm";
}

/** Whole minutes left, rounded up as the panel rounds them, or null unless warm. */
export function minutesLeft(cache: PromptCache, now: number): number | null {
  if (clockState(cache, now) !== "warm" || cache.expiresAt === null) return null;
  return Math.ceil((cache.expiresAt - now) / MINUTE);
}

function clockTime(at: number, now: number): string {
  const sameDay = new Date(at).toDateString() === new Date(now).toDateString();
  const options: Intl.DateTimeFormatOptions = sameDay
    ? { hour: "2-digit", minute: "2-digit" }
    : { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" };
  return new Date(at).toLocaleString(undefined, options);
}

/** "Model", "Model and effort", "Model, effort and fast mode". */
export function settingsChanged(changed: readonly CacheSetting[]): string {
  const names = changed.map((s) => SETTING_NAMES[s]);
  const listed =
    names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return listed.charAt(0).toUpperCase() + listed.slice(1);
}

export function tooltip(cache: PromptCache, now: number): string {
  const state = clockState(cache, now);
  if (cache.compacted) return "Prompt cache: compacted, so the next message re-caches";
  if (cache.expiresAt === null) return "Prompt cache: no reading yet";
  const at = clockTime(cache.expiresAt, now);
  if (state === "cold") return `Prompt cache expired at ${at}`;
  if (state === "changed") {
    return `${settingsChanged(cache.changed)} changed, so the next message re-caches\nSwitch back before ${at} to keep the cache`;
  }
  return `Prompt cache expires at ${at}`;
}

/** The milliseconds until the minute figure next changes, or null once nothing will. */
export function nextChange(cache: PromptCache, now: number): number | null {
  if (cache.compacted || cache.expiresAt === null || cache.expiresAt <= now) return null;
  return (cache.expiresAt - now) % MINUTE || MINUTE;
}

/**
 * The time, re-read whenever the figure is due to change. A timeout to that moment rather than an
 * interval, recomputed from the clock each time, so a machine that slept catches up on waking.
 */
function useNow(cache: PromptCache): number {
  const [, setTick] = useState(0);
  const now = Date.now();
  const wait = nextChange(cache, now);
  useEffect(() => {
    if (wait === null) return undefined;
    const timer = setTimeout(() => setTick((t) => t + 1), wait + 20);
    return () => clearTimeout(timer);
  });
  return now;
}

function ClockIcon(): ReactNode {
  return (
    <svg
      width="1.15em"
      height="1.15em"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ display: "block", flex: "none" }}
    >
      <circle cx="8" cy="8" r="6.2" />
      <path d="M8 4.7V8l2.3 1.5" />
    </svg>
  );
}

function Clock({ cache }: { readonly cache: Store<PromptCache> }): ReactNode {
  const current = useStore(cache);
  const now = useNow(current);
  const state = clockState(current, now);
  const minutes = minutesLeft(current, now);
  // Changed reads as lapsed: either way the next message re-caches.
  const red = state === "cold" || state === "changed";
  return (
    <Pill muted={state === "unknown"} title={tooltip(current, now)}>
      <span
        className={CLOCK_CLASS}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "0.3em",
          color: red ? EXPIRED_COLOUR : undefined,
        }}
      >
        <ClockIcon />
        {!red && (
          // Fixed width, so the footer re-measures only at expiry and back (D54).
          <span style={{ display: "inline-block", minWidth: "3ch", textAlign: "center" }}>
            {minutes === null ? "–" : `${minutes}m`}
          </span>
        )}
      </span>
    </Pill>
  );
}

/** Claude Code's indicator, hidden while our clock is anywhere on the page. */
export function hideTheirs(indicatorClass: string): string {
  return `body:has(.${CLOCK_CLASS}) .${indicatorClass} { display: none !important; }`;
}

export default definePlugin({
  setup(ctx: PluginContext) {
    const cache = storeFrom(ctx.onPromptCache, UNKNOWN);
    const theirs = ctx.optional.anchor("cacheIndicator");
    if (theirs !== null) ctx.style(hideTheirs(theirs));
    ctx.element("clock", () => <Clock cache={cache} />);
  },
});
