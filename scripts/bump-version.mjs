// Bump the provider version everywhere it appears, in one step.
// Rule: every change to this repo ships with a version bump, so Vega
// clients pick the update up.
//
//   node scripts/bump-version.mjs patch        (or minor / major)
//   node scripts/bump-version.mjs 1.2.2
//   node scripts/bump-version.mjs patch --icon (also rename the icon file,
//                                               only when the icon changed)
//
// Updates package.json, package-lock.json, and manifest.json.
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const renameIcon = args.includes("--icon");
const requested = args.find((arg) => arg !== "--icon");

const readJson = (name) => JSON.parse(readFileSync(join(root, name), "utf8"));
const writeJson = (name, value) =>
  writeFileSync(join(root, name), JSON.stringify(value, null, 2) + "\n");

const pkg = readJson("package.json");
const manifest = readJson("manifest.json");
const previous = pkg.version;

function resolveNext() {
  if (/^\d+\.\d+\.\d+$/.test(requested ?? "")) return requested;
  const [major, minor, patch] = previous.split(".").map(Number);
  if (requested === "patch") return `${major}.${minor}.${patch + 1}`;
  if (requested === "minor") return `${major}.${minor + 1}.0`;
  if (requested === "major") return `${major + 1}.0.0`;
  return null;
}

const next = resolveNext();
if (!next) {
  console.error("Usage: node scripts/bump-version.mjs <patch|minor|major|x.y.z> [--icon]");
  process.exit(1);
}
if (next === previous) {
  console.error(`Version is already ${next}`);
  process.exit(1);
}

pkg.version = next;
writeJson("package.json", pkg);

if (existsSync(join(root, "package-lock.json"))) {
  const lock = readJson("package-lock.json");
  lock.version = next;
  if (lock.packages?.[""]) lock.packages[""].version = next;
  writeJson("package-lock.json", lock);
}

for (const entry of manifest) {
  entry.version = next;
  if (renameIcon && typeof entry.icon === "string") {
    entry.icon = entry.icon.replaceAll(previous, next);
  }
}
writeJson("manifest.json", manifest);

if (renameIcon) {
  const oldIcon = join(root, `circleftp-vega-icon-${previous}.png`);
  const newIcon = join(root, `circleftp-vega-icon-${next}.png`);
  if (existsSync(oldIcon)) {
    renameSync(oldIcon, newIcon);
    console.log(`Renamed icon -> circleftp-vega-icon-${next}.png`);
  }
}

console.log(`Bumped ${previous} -> ${next}`);
console.log("Next: npm run build, commit, and push.");
