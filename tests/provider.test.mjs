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
    filter: "6",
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

// Latest (filter "80") is CircleFTP's mixed feed with games/apps/courses,
// so the provider must never query it: it merges the video categories
// from the catalog instead, deduplicated and newest first.
test("getPosts Latest merges video categories, never the mixed feed", async () => {
  const requested = [];
  const byCategory = {
    6: [
      { id: 10, name: "Older Movie", image: "a.jpg", createdAt: "2026-12-10T00:00:00Z" },
      { id: 11, name: "Shared Title", image: "b.jpg", createdAt: "2026-12-12T00:00:00Z" },
    ],
    15: [
      { id: 11, name: "Shared Title", image: "b.jpg", createdAt: "2026-12-12T00:00:00Z" },
      { id: 12, name: "Newest Show", image: "c.jpg", createdAt: "2026-12-13T00:00:00Z" },
    ],
  };
  const providerContext = {
    axios: {
      get: async (url) => {
        requested.push(url);
        const category = new URL(url).searchParams.get("categoryExact");
        return { data: { posts: byCategory[category] ?? [] } };
      },
    },
  };
  const posts = await getPosts({
    filter: "80",
    page: 1,
    providerValue: "circleftp",
    signal: undefined,
    providerContext,
  });
  assert.ok(requested.length > 1, "Latest should query each video category");
  assert.ok(
    requested.every((url) => !url.includes("categoryExact=80")),
    "Latest must not query the mixed feed (categoryExact=80)",
  );
  assert.deepEqual(
    posts.map((post) => post.title),
    ["Newest Show", "Shared Title", "Older Movie"],
  );
});

// searchTerm + categoryExact returns nothing from the API (v1.2.4 bug),
// so Search runs a plain search and drops non-video posts by checking
// each result's metadata: known non-video types and archive/installer
// content go, playable videos and inconclusive results stay.
test("getSearchPosts plain-searches and drops non-video results", async () => {
  const requested = [];
  const searchItems = [
    { id: 1, name: "Found Movie", image: "m.jpg" },
    { id: 2, name: "Found Game", image: "g.jpg" },
    { id: 3, name: "[Udemy]-only Course", image: "c.jpg" },
    { id: 4, name: "Found Series", image: "s.jpg" },
    { id: 5, name: "Mystery Post", image: "x.jpg" },
  ];
  const metaById = {
    1: { type: "singleVideo", content: "http://example.test/movie.mkv" },
    2: { type: "game", content: "http://example.test/game.zip" },
    4: {
      type: "series",
      content: [{ seasonName: "Season 1", episodes: [{ link: "http://example.test/ep1.mp4" }] }],
    },
    // 5 has no metadata entry: the check fails and the result is kept.
  };
  const providerContext = {
    axios: {
      get: async (url) => {
        requested.push(url);
        const parsed = new URL(url);
        if (parsed.searchParams.has("searchTerm")) {
          return { data: { posts: searchItems } };
        }
        const id = parsed.pathname.split("/").pop();
        if (metaById[id]) return { data: metaById[id] };
        throw new Error("not found");
      },
    },
  };
  const posts = await getSearchPosts({
    searchQuery: "Found",
    page: 1,
    providerValue: "circleftp",
    signal: undefined,
    providerContext,
  });
  const searchRequests = requested.filter((url) => url.includes("searchTerm="));
  assert.equal(searchRequests.length, 1, "Search should be one plain search");
  assert.ok(
    !searchRequests[0].includes("categoryExact"),
    "searchTerm must not be combined with categoryExact (returns empty)",
  );
  assert.deepEqual(
    posts.map((post) => post.title),
    ["Found Movie", "Found Series", "Mystery Post"],
  );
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

test("getStream quality ignores digits buried in ids", async () => {
  const qualityOf = async (link) => (await getStream({ link }))[0]?.quality;
  assert.equal(await qualityOf("http://example.test/id720123/movie.mkv"), undefined);
  assert.equal(await qualityOf("http://example.test/abc720def.mkv"), undefined);
  assert.equal(await qualityOf("http://example.test/movie.mkv?token=1080abc"), undefined);
  assert.equal(await qualityOf("http://example.test/movie.720p.mkv"), "720");
  assert.equal(await qualityOf("http://example.test/720p/movie.mkv"), "720");
  assert.equal(await qualityOf("http://example.test/movie-1920x1080.mkv"), "1080");
  assert.equal(await qualityOf("http://example.test/movie-4K.mkv"), "2160");
  assert.equal(await qualityOf("http://example.test/movie.480.mkv"), "480");
});

test("getMeta forwards the abort signal and shared timeout", async () => {
  const seen = [];
  const providerContext = {
    axios: {
      get: async (url, config) => {
        seen.push(config);
        return {
          data: {
            name: "Example Movie",
            type: "singleVideo",
            content: "http://example.test/movie.mkv",
          },
        };
      },
    },
  };
  const controller = new AbortController();
  const meta = await getMeta({
    link: "42",
    signal: controller.signal,
    providerContext,
  });
  assert.equal(meta.title, "Example Movie");
  assert.equal(seen[0].signal, controller.signal);
  assert.equal(seen[0].timeout, 12000);
});
