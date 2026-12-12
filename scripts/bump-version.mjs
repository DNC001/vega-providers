// Bump the provider version everywhere it appears, in one step:
//   node scripts/bump-version.mjs 1.2.2
// Updates package.json, manifest.json (version + icon URL), and renames
// the versioned icon file so jsDelivr serves the new icon immediately.
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const next = process.argv[2];

if (!/^\d+\.\d+\.\d+$/.test(next ?? "")) {
  console.error("Usage: node scripts/bump-version.mjs <major.minor.patch>");
  process.exit(1);
}

const readJson = (name) => JSON.parse(readFileSync(join(root, name), "utf8"));
const writeJson = (name, value) =>
  writeFileSync(join(root, name), JSON.stringify(value, null, 2) + "\n");

const pkg = readJson("package.json");
const manifest = readJson("manifest.json");
const previous = pkg.version;

if (next === previous) {
  console.error(`Version is already ${next}`);
  process.exit(1);
}

pkg.version = next;
writeJson("package.json", pkg);

for (const entry of manifest) {
  entry.version = next;
  if (typeof entry.icon === "string") {
    entry.icon = entry.icon.replaceAll(previous, next);
  }
}
writeJson("manifest.json", manifest);

const oldIcon = join(root, `circleftp-vega-icon-${previous}.png`);
const newIcon = join(root, `circleftp-vega-icon-${next}.png`);
if (existsSync(oldIcon)) {
  renameSync(oldIcon, newIcon);
  console.log(`Renamed icon -> circleftp-vega-icon-${next}.png`);
}

console.log(`Bumped ${previous} -> ${next}`);
console.log("Next: npm run build, commit, and push.");
