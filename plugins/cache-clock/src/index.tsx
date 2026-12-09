/**
 * Minutes until the session's prompt cache lapses: a clock in the composer footer, red once it has.
 * The figures are the host's (D152); this draws them, and hides Claude Code's own indicator while
 * this one is on the page.
 */
import {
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

const UNKNOWN: PromptCache = { expiresAt: null, ttl: null, compacted: false };

export type ClockState = "unknown" | "warm" | "cold";

export function clockState(cache: PromptCache, now: number): ClockState {
  if (cache.compacted) return "cold";
  if (cache.expiresAt === null) return "unknown";
  return cache.expiresAt > now ? "warm" : "cold";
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

export function tooltip(cache: PromptCache, now: number): string {
  if (cache.compacted) return "Prompt cache: compacted, so the next message re-caches";
  if (cache.expiresAt === null) return "Prompt cache: no reading yet";
  const at = clockTime(cache.expiresAt, now);
  return cache.expiresAt > now ? `Prompt cache expires at ${at}` : `Prompt cache expired at ${at}`;
}

/** The milliseconds until the minute figure next changes, or null once nothing will. */
export function nextChange(cache: PromptCache, now: number): number | null {
  if (clockState(cache, now) !== "warm" || cache.expiresAt === null) return null;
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
  return (
    <Pill muted={state === "unknown"} title={tooltip(current, now)}>
      <span
        className={CLOCK_CLASS}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "0.3em",
          color: state === "cold" ? EXPIRED_COLOUR : undefined,
        }}
      >
        <ClockIcon />
        {state !== "cold" && (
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
