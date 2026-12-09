/**
 * A tiny static server standing in for the installed extension directory: the fixture page, the
 * bundle wrapped in the two lines the injector adds, the snapshot's other webview files untouched,
 * and the payload directory the injector would otherwise write beside it. No dependency reads or writes
 * the live extension directory; `bundleDir` is always a corpus snapshot.
 */
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import type { Surface } from "@rigline/plugin-api/internal";
import { type AppModels, type AppSession, fixturePage, type Look } from "./page.ts";

/** The exact two lines docs/host.md records the injector adding around the bundle's bytes. */
const PRE_LINE = 'import"./rigline/pre.js";/*RIGLINE-PRE*/\n';
const POST_LINE =
  '\n/*RIGLINE-POST*/import("./rigline/post.js").catch((e)=>console.error("[rigline] post-hook",e));\n';

/** The nonce baked into the fixture page's CSP and its script tags. Fixed: nothing here reads it back. */
const NONCE = "riglineharness";

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".js": "application/javascript",
  ".css": "text/css",
  ".html": "text/html",
  ".json": "application/json",
  ".map": "application/json",
};

function contentType(path: string): string {
  return CONTENT_TYPES[extname(path)] ?? "application/octet-stream";
}

export interface HarnessOptions {
  /** A corpus snapshot's `webview/` directory, every file of which is served. */
  readonly bundleDir: string;
  /** Where `preparePayload` wrote pre.js, post.js, generated.js, registry.js and plugins/. */
  readonly payloadDir: string;
  readonly surface: Surface;
  /** Fixed port, for a test that wants a stable URL. Ephemeral (0) by default. */
  readonly port?: number;
  /** Whether the fake host says the app should stamp its own messages; on by default, as live. */
  readonly appTimestamps?: boolean;
  /** The CLI's `timeFormat` in `init`'s state; absent leaves `claudeSettings` out. */
  readonly appTimeFormat?: string;
  /** The models the fake host offers and launches on. */
  readonly appModels?: AppModels;
  /** A session saved on disk, which the fake host lists and loads. */
  readonly appSession?: AppSession;
  readonly look: Look;
}

export interface Harness {
  readonly url: string;
  close(): Promise<void>;
}

function send(res: ServerResponse, status: number, body: string | Buffer, type: string): void {
  res.writeHead(status, { "content-type": type });
  res.end(body);
}

async function handle(
  req: IncomingMessage,
  res: ServerResponse,
  options: HarnessOptions,
): Promise<void> {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  const path = url.pathname;

  if (path === "/") {
    const page = fixturePage({
      surface: options.surface,
      nonce: NONCE,
      appTimestamps: options.appTimestamps,
      appTimeFormat: options.appTimeFormat,
      appModels: options.appModels,
      appSession: options.appSession,
      look: options.look,
    });
    send(res, 200, page, "text/html");
    return;
  }
  if (path === "/index.js") {
    const bundle = await readFile(join(options.bundleDir, "index.js"));
    const injected = Buffer.concat([Buffer.from(PRE_LINE), bundle, Buffer.from(POST_LINE)]);
    send(res, 200, injected, "application/javascript");
    return;
  }
  const [root, rel] = path.startsWith("/rigline/")
    ? [options.payloadDir, path.slice("/rigline/".length)]
    : [options.bundleDir, path.slice(1)];
  const file = confined(root, rel);
  if (file === null) {
    send(res, 403, "forbidden", "text/plain");
    return;
  }
  const body = await readFile(file).catch(() => null);
  if (body === null) {
    send(res, 404, `not found: ${path}`, "text/plain");
    return;
  }
  send(res, 200, body, contentType(file));
}

/** `rel` under `root`, or null if it would climb out: a leading ".." is stripped after normalizing. */
function confined(root: string, rel: string): string | null {
  const file = join(root, normalize(rel).replace(/^([.][.][/\\])+/, ""));
  return file.startsWith(root + sep) ? file : null;
}

/** Start the harness server. Resolves once it is listening. */
export function startHarness(options: HarnessOptions): Promise<Harness> {
  return new Promise((resolve, reject) => {
    const server: Server = createServer((req, res) => {
      handle(req, res, options).catch((e) => {
        res.writeHead(500, { "content-type": "text/plain" });
        res.end(`harness server error: ${e instanceof Error ? e.message : String(e)}`);
      });
    });
    server.on("error", reject);
    server.listen(options.port ?? 0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : options.port;
      resolve({
        url: `http://127.0.0.1:${port}/`,
        close: () =>
          new Promise<void>((res, rej) => {
            server.close((err) => (err ? rej(err) : res()));
          }),
      });
    });
  });
}
