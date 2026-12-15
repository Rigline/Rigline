/**
 * Whether the engine injects the Claude Code this editor loads, and which versions of it are there.
 *
 * The engine injects `~/.vscode/extensions` alone, so a companion installed anywhere else — another
 * editor, a portable VS Code, a remote host — would inject VS Code's Claude Code and report green
 * over a panel it never touched.
 */
import { readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, posix, win32 } from "node:path";
import { CLAUDE_CODE } from "./editor.ts";

/** Core's `EXTENSIONS_DIR`, in `packages/core/src/extension/locate.ts`, which this copies. */
export function injectedDir(home: string = homedir(), platform = process.platform): string {
  return (platform === "win32" ? win32 : posix).join(home, ".vscode", "extensions");
}

/** Whether `extensionsDir`, where this editor installs extensions, is the one the engine injects. */
export function injectsHere(
  extensionsDir: string,
  home: string = homedir(),
  platform: NodeJS.Platform = process.platform,
): boolean {
  const path = platform === "win32" ? win32 : posix;
  const mine = path.resolve(extensionsDir);
  const injected = path.resolve(injectedDir(home, platform));
  return platform === "win32" ? mine.toLowerCase() === injected.toLowerCase() : mine === injected;
}

/** Core's `DELETING_SUFFIX`, in `packages/core/src/extension/locate.ts`, which this copies. */
const DELETING_SUFFIX = ".vsctmp";

/**
 * Every installed Claude Code directory, by name, sorted, less any VS Code is deleting (D113).
 *
 * The root is the companion's own parent, which is the directory this host installs user
 * extensions into — we are in it, and it is there whether or not Claude Code is. Read from disk
 * rather than asked of VS Code, because `extensionUri` is fixed at what this host loaded and so
 * cannot report an install that happened since (D82).
 */
export function installedIn(root: string): () => readonly string[] {
  const prefix = `${CLAUDE_CODE}-`.toLowerCase();
  return () => {
    try {
      return readdirSync(root, { withFileTypes: true })
        .filter((entry) => {
          const name = entry.name.toLowerCase();
          return entry.isDirectory() && name.startsWith(prefix) && !name.endsWith(DELETING_SUFFIX);
        })
        .map((entry) => join(root, entry.name))
        .sort();
    } catch {
      // Unreadable is reported as nothing installed, which the next look corrects if it was a blip.
      return [];
    }
  };
}
