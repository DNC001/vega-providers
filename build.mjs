// Builds each provider under providers/<name>/*.ts into dist/<name>/*.js
// as minified CommonJS bundles, matching the format Vega loads.
import * as esbuild from "esbuild";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const providersDir = join(root, "providers");

const providers = readdirSync(providersDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

if (providers.length === 0) {
  throw new Error("No providers found under providers/");
}

for (const provider of providers) {
  const entryPoints = readdirSync(join(providersDir, provider))
    .filter((file) => file.endsWith(".ts"))
    .sort()
    .map((file) => join(providersDir, provider, file));

  await esbuild.build({
    entryPoints,
    outdir: join(root, "dist", provider),
    bundle: true,
    minify: true,
    format: "cjs",
    target: "es2016",
    platform: "node",
  });

  console.log(`Built ${provider}: ${entryPoints.length} bundle(s) -> dist/${provider}/`);
}
