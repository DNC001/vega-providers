// Smoke tests for the built bundles in dist/, with a mocked API client.
// Run with: npm run build && npm test
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import test from "node:test";

const require = createRequire(import.meta.url);
const { catalog, genres } = require("../dist/circleftp/catalog.js");
const { getPosts, getSearchPosts } = require("../dist/circleftp/posts.js");
const { getMeta } = require("../dist/circleftp/meta.js");
const { getStream } = require("../dist/circleftp/stream.js");

const contextWith = (data) => ({
  axios: { get: async () => ({ data }) },
});

test("catalog and genres have title/filter pairs", () => {
  for (const list of [catalog, genres]) {
    assert.ok(Array.isArray(list) && list.length > 0);
    for (const item of list) {
      assert.equal(typeof item.title, "string");
      assert.equal(typeof item.filter, "string");
    }
  }
});

test("getPosts maps API items to posts", async () => {
  const providerContext = contextWith({
    posts: [{ id: 42, name: "Example Movie", image: "poster.jpg" }],
  });
  const posts = await getPosts({
    filter: "80",
    page: 1,
    providerValue: "circleftp",
    signal: undefined,
    providerContext,
  });
  assert.equal(posts.length, 1);
  assert.equal(posts[0].title, "Example Movie");
  assert.equal(posts[0].link, "42");
  assert.match(posts[0].image, /\/uploads\/poster\.jpg$/);
});

test("getSearchPosts returns [] for an empty query", async () => {
  const posts = await getSearchPosts({
    searchQuery: "   ",
    page: 1,
    providerValue: "circleftp",
    signal: undefined,
    providerContext: contextWith({ posts: [] }),
  });
  assert.deepEqual(posts, []);
});

test("getMeta maps a movie response", async () => {
  const providerContext = contextWith({
    name: "Example Movie",
    image: "/poster.jpg",
    year: "2024",
    quality: "1080p",
    type: "singleVideo",
    content: "http://example.test/movie.mkv",
  });
  const meta = await getMeta({ link: "42", providerContext });
  assert.equal(meta.title, "Example Movie");
  assert.equal(meta.type, "movie");
  assert.equal(meta.linkList[0].directLinks[0].link, "http://example.test/movie.mkv");
});

test("getStream detects type and quality", async () => {
  const streams = await getStream({ link: "http://example.test/movie.1080p.mkv" });
  assert.equal(streams.length, 1);
  assert.equal(streams[0].type, "mkv");
  assert.equal(streams[0].quality, "1080");
  assert.deepEqual(await getStream({ link: "not-a-url" }), []);
});

test("bundles carry the manifest version stamp", () => {
  const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
  const { version } = manifest.find((entry) => entry.value === "circleftp");
  for (const name of ["catalog", "meta", "posts", "stream"]) {
    const code = readFileSync(new URL(`../dist/circleftp/${name}.js`, import.meta.url), "utf8");
    assert.ok(
      code.startsWith(`// @vega-provider circleftp\n// @vega-version ${version}\n`),
      `${name}.js stamp does not match manifest v${version} - bump, then rebuild`,
    );
  }
});
