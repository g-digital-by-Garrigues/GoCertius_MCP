import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

let cachedPackageVersion: string | undefined;

/**
 * The version this server states: in `initialize`, on /healthz and in its first log line. Read from the
 * package.json nearest to this module — the published package's own when bundled into dist/server.js.
 * It is not a value the generated code can carry: that code is emitted before the release is numbered, and
 * every release up to 3.0.0 / 1.7.0 told its clients it was "1.0.0". Nor is it `npm_package_version`, which
 * exists only under `npm run` (and under `npx` can name the CALLER's project), so the Docker image and
 * `node dist/server.js` reported "0.0.1" (#139).
 */
export function packageVersion(): string {
  if (cachedPackageVersion !== undefined) return cachedPackageVersion;
  let version: string | undefined;
  try {
    let dir = dirname(fileURLToPath(import.meta.url));
    for (let i = 0; i < 5 && version === undefined; i++) {
      try {
        const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
          version?: unknown;
        };
        if (typeof pkg.version === "string") version = pkg.version;
        break; // the nearest package.json decides, as it does for Node itself
      } catch {
        const parent = dirname(dir);
        if (parent === dir) break;
        dir = parent;
      }
    }
  } catch {
    // import.meta.url not a file URL — fall through to the defaults
  }
  cachedPackageVersion = version ?? process.env.npm_package_version ?? "0.0.1";
  return cachedPackageVersion;
}
