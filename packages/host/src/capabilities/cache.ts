import { CONTRACTS } from "@rigline/plugin-api/internal";
import {
  type CapabilityModule,
  declaredSwitch,
  undeclared,
  usedOnSurface,
} from "../kernel/types.ts";
import { promptCacheVerdict } from "../kernel/verdicts.ts";

/** `ctx.onPromptCache(handler)`: when the prompt cache lapses, derived by the kernel (D152). */
export const promptCacheModule: CapabilityModule<"promptCache"> = {
  contract: CONTRACTS.find(
    (c) => c.key === "promptCache",
  ) as CapabilityModule<"promptCache">["contract"],
  grant({ plugin, kernel, own, guard }) {
    if (!declaredSwitch(plugin, "promptCache")) {
      return { onPromptCache: undeclared("onPromptCache", "promptCache") };
    }
    return {
      onPromptCache(handler) {
        return own(kernel.promptCache.subscribe(guard("onPromptCache() handler", handler)));
      },
    };
  },
  checks(kernel) {
    const used = usedOnSurface(kernel, "promptCache");
    return [
      {
        name: "prompt cache: reply observed",
        run: () =>
          promptCacheVerdict(
            used,
            kernel.promptCache.current,
            kernel.promptCache.stats,
            Date.now(),
          ),
      },
    ];
  },
};
