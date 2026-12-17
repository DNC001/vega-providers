// Builds each provider under providers/<name>/*.ts into dist/<name>/*.js
// as minified CommonJS bundles, matching the format Vega loads.
import * as esbuild from "esbuild";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const providersDir = join(root, "providers");

// Vega reads this version stamp to detect stale CDN copies of the bundles,
// so it must match manifest.json. Bump first, then build.
const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
const versionByProvider = new Map(manifest.map((entry) => [entry.value, entry.version]));

const providers = readdirSync(providersDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

if (providers.length === 0) {
  throw new Error("No providers found under providers/");
}

for (const provider of providers) {
  // Files starting with "_" are shared helpers (e.g. _api.ts): they are
  // bundled into the entry points importing them, not built standalone.
  const entryPoints = readdirSync(join(providersDir, provider))
    .filter((file) => file.endsWith(".ts") && !file.startsWith("_"))
    .sort()
    .map((file) => join(providersDir, provider, file));

  const version = versionByProvider.get(provider);
  if (!version) {
    throw new Error(`Provider "${provider}" has no entry in manifest.json`);
  }

  await esbuild.build({
    entryPoints,
    banner: {
      js: `// @vega-provider ${provider}\n// @vega-version ${version}`,
    },
    outdir: join(root, "dist", provider),
    bundle: true,
    minify: true,
    format: "cjs",
    target: "es2016",
    platform: "node",
  });

  console.log(`Built ${provider}: ${entryPoints.length} bundle(s) -> dist/${provider}/`);
}
