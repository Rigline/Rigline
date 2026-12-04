import { CONTRACTS, rendersOn } from "@rigline/plugin-api/internal";
import {
  type CapabilityModule,
  declaredSwitch,
  undeclared,
  usedOnSurface,
} from "../kernel/types.ts";
import { transcriptVerdict } from "../kernel/verdicts.ts";

/**
 * `ctx.decorateTranscript(build)`: one entry per transcript row, with its real time, and a node
 * mounted inside the row for each entry the plugin wants to decorate.
 *
 * Refuses up front when no React renderer injected into the hook, rather than registering a
 * decorator that can never fire: every other way this can go wrong is a refusal at load, and
 * this would otherwise be the silent hole among them.
 *
 * A declaration the tables cannot serve registers nothing, because only an optional one gets this
 * far: a required one was refused at load, and optional means going without (D41).
 *
 * On a surface with no rows it registers nothing instead, which is not the same case and not a
 * fault. It is also not free to get wrong: the sweep runs on the React commit signal, so a decorator
 * registered on the session list queried for rows once per commit — twenty-seven thousand times in
 * one measured run — to find what could not be there.
 */
const contract = CONTRACTS.find(
  (c) => c.key === "transcript",
) as CapabilityModule<"transcript">["contract"];

export const transcriptModule: CapabilityModule<"transcript"> = {
  contract,
  grant({ plugin, kernel, own, disable }) {
    if (!declaredSwitch(plugin, "transcript")) {
      return { decorateTranscript: undeclared("decorateTranscript", "transcript") };
    }
    return {
      decorateTranscript(build) {
        if (!rendersOn("transcriptRow", kernel.surface)) return () => {};
        if (contract.gaps(true, kernel.tables).length > 0) return () => {};
        if (!kernel.transcript.available()) {
          throw new Error(
            "decorateTranscript() has no React renderer: the devtools hook the pre hook installed was never injected, so no row can be identified",
          );
        }
        return own(kernel.transcript.decorate(plugin.name, plugin.order, build, disable));
      },
    };
  },
  checks(kernel) {
    const used = usedOnSurface(kernel, "transcript");
    // Held by the check rather than by the service: how long rows have been present with nothing
    // timed is a fact about how long anybody has been *asking*, and nothing else wants to know.
    let untimedSince: number | null = null;
    return [
      {
        name: "transcript: rows identified and timed",
        run: () => {
          if (!rendersOn("transcriptRow", kernel.surface)) {
            return {
              verdict: "n/a",
              detail: `the ${kernel.surface} surface renders no transcript`,
            };
          }
          const gaps = contract.gaps(true, kernel.tables);
          if (gaps.length > 0) return { verdict: "n/a", detail: gaps.join("; ") };
          const { rows, entries, timed } = kernel.diagnostics.transcript;
          if (entries === 0 || timed > 0) untimedSince = null;
          else if (untimedSince === null) untimedSince = performance.now();
          const stuck = untimedSince === null ? null : performance.now() - untimedSince;
          return transcriptVerdict(used, rows, entries, timed, stuck);
        },
      },
    ];
  },
};
