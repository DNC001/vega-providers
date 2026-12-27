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

// v1.2.7: Search metadata checks run with a concurrency cap (max 6)
// instead of all at once, and results keep their original order.
test("getSearchPosts caps metadata-check concurrency and keeps order", async () => {
  const items = Array.from({ length: 12 }, (_, i) => ({
    id: i + 1,
    name: `Movie ${i + 1}`,
    image: "m.jpg",
  }));
  let active = 0;
  let maxActive = 0;
  const providerContext = {
    axios: {
      get: async (url) => {
        if (new URL(url).searchParams.has("searchTerm")) {
          return { data: { posts: items } };
        }
        active++;
        maxActive = Math.max(maxActive, active);
        await new Promise((resolve) => setTimeout(resolve, 15));
        active--;
        return {
          data: { type: "singleVideo", content: "http://example.test/m.mkv" },
        };
      },
    },
  };
  const posts = await getSearchPosts({
    searchQuery: "Movie",
    page: 1,
    providerValue: "circleftp",
    signal: undefined,
    providerContext,
  });
  assert.ok(maxActive <= 6, `expected at most 6 concurrent checks, saw ${maxActive}`);
  assert.ok(maxActive > 1, "checks should still run in parallel");
  assert.deepEqual(
    posts.map((post) => post.title),
    items.map((item) => item.name),
  );
});

// v1.2.7: duplicates and posts with an empty link (nothing for Vega to
// open) are dropped from category lists and Search results.
test("getPosts and getSearchPosts drop duplicates and empty links", async () => {
  const messy = [
    { id: 1, name: "One", image: "a.jpg" },
    { id: 1, name: "One Again", image: "a.jpg" },
    { name: "No Id", image: "b.jpg" },
    { id: "", name: "Empty Id", image: "c.jpg" },
    { id: 2, name: "Two", image: "d.jpg" },
  ];
  const categoryPosts = await getPosts({
    filter: "6",
    page: 1,
    providerValue: "circleftp",
    signal: undefined,
    providerContext: contextWith({ posts: messy }),
  });
  assert.deepEqual(
    categoryPosts.map((post) => post.title),
    ["One", "Two"],
  );

  const providerContext = {
    axios: {
      get: async (url) => {
        if (new URL(url).searchParams.has("searchTerm")) {
          return { data: { posts: messy } };
        }
        return {
          data: { type: "singleVideo", content: "http://example.test/m.mkv" },
        };
      },
    },
  };
  const searchPosts = await getSearchPosts({
    searchQuery: "One",
    page: 1,
    providerValue: "circleftp",
    signal: undefined,
    providerContext,
  });
  assert.deepEqual(
    searchPosts.map((post) => post.title),
    ["One", "Two"],
  );
});

// v1.2.7: a cancellation by Vega propagates instead of being swallowed
// into [] / "Error loading" / a kept Search result.
test("abort errors propagate from getMeta, getPosts and getSearchPosts", async () => {
  const canceled = Object.assign(new Error("canceled"), {
    name: "CanceledError",
    code: "ERR_CANCELED",
  });
  const abortingContext = {
    axios: {
      get: async () => {
        throw canceled;
      },
    },
  };
  await assert.rejects(
    getMeta({ link: "42", providerContext: abortingContext }),
    /canceled/,
  );
  await assert.rejects(
    getPosts({
      filter: "6",
      page: 1,
      providerValue: "circleftp",
      signal: undefined,
      providerContext: abortingContext,
    }),
    /canceled/,
  );
  await assert.rejects(
    getSearchPosts({
      searchQuery: "Movie",
      page: 1,
      providerValue: "circleftp",
      signal: undefined,
      providerContext: abortingContext,
    }),
    /canceled/,
  );

  // Cancellation during a Search metadata check must also propagate,
  // not keep the result.
  const abortDuringCheck = {
    axios: {
      get: async (url) => {
        if (new URL(url).searchParams.has("searchTerm")) {
          return { data: { posts: [{ id: 1, name: "Movie", image: "m.jpg" }] } };
        }
        throw Object.assign(new Error("aborted"), { name: "AbortError" });
      },
    },
  };
  await assert.rejects(
    getSearchPosts({
      searchQuery: "Movie",
      page: 1,
      providerValue: "circleftp",
      signal: undefined,
      providerContext: abortDuringCheck,
    }),
    /aborted/,
  );
});

// v1.2.7: protocol-relative URLs ("//host/path") get the http scheme
// instead of the API base prefixed onto the host.
test("protocol-relative image and content URLs resolve with http", async () => {
  const posts = await getPosts({
    filter: "6",
    page: 1,
    providerValue: "circleftp",
    signal: undefined,
    providerContext: contextWith({
      posts: [{ id: 1, name: "One", image: "//cdn.example.test/poster.jpg" }],
    }),
  });
  assert.equal(posts[0].image, "http://cdn.example.test/poster.jpg");

  const meta = await getMeta({
    link: "42",
    providerContext: contextWith({
      name: "Example Movie",
      image: "//cdn.example.test/poster.jpg",
      type: "singleVideo",
      content: "//cdn.example.test/movie.mkv",
    }),
  });
  assert.equal(meta.image, "http://cdn.example.test/poster.jpg");
  assert.equal(
    meta.linkList[0].directLinks[0].link,
    "http://cdn.example.test/movie.mkv",
  );
});

// v1.2.7: Latest's category list is derived from catalog.ts, so it
// queries exactly the catalog filters except "80" (Latest itself).
test("Latest queries exactly the catalog categories except Latest", async () => {
  const requested = [];
  const providerContext = {
    axios: {
      get: async (url) => {
        requested.push(new URL(url).searchParams.get("categoryExact"));
        return { data: { posts: [] } };
      },
    },
  };
  await getPosts({
    filter: "80",
    page: 1,
    providerValue: "circleftp",
    signal: undefined,
    providerContext,
  });
  assert.deepEqual(
    [...requested].sort(),
    catalog
      .map((entry) => entry.filter)
      .filter((filter) => filter !== "80")
      .sort(),
  );
});

// Rating badge: only from CircleFTP's own data. List items carrying a
// rating field (or a labelled rating in metaData) get a cornerTag like
// "7.5★"; implausible values (0, a year, "PG-13") get no badge.
test("getPosts shows a rating cornerTag only when the API carries one", async () => {
  const posts = await getPosts({
    filter: "6",
    page: 1,
    providerValue: "circleftp",
    signal: undefined,
    providerContext: contextWith({
      posts: [
        { id: 1, name: "Rated Number", image: "a.jpg", rating: 7.54 },
        { id: 2, name: "Rated Text", image: "b.jpg", imdbRating: "8.2/10" },
        { id: 3, name: "Rated Meta", image: "c.jpg", metaData: "IMDb Rating: 6.9" },
        { id: 4, name: "No Rating", image: "d.jpg" },
        { id: 5, name: "Zero Rating", image: "e.jpg", rating: 0 },
        { id: 6, name: "Year As Rating", image: "f.jpg", rating: 2024 },
        { id: 7, name: "Age Rating", image: "g.jpg", rating: "PG-13" },
      ],
    }),
  });
  assert.deepEqual(
    posts.map((post) => post.cornerTag),
    ["7.5★", "8.2★", "6.9★", undefined, undefined, undefined, undefined],
  );
});

// Search already fetches metadata per result, so a rating that only
// exists on the metadata response still reaches the poster badge.
test("getSearchPosts takes the rating from the metadata check", async () => {
  const providerContext = {
    axios: {
      get: async (url) => {
        if (new URL(url).searchParams.has("searchTerm")) {
          return {
            data: {
              posts: [
                { id: 1, name: "Meta Rated", image: "a.jpg" },
                { id: 2, name: "List Rated", image: "b.jpg", rating: 9 },
              ],
            },
          };
        }
        const id = new URL(url).pathname.split("/").pop();
        return {
          data: {
            type: "singleVideo",
            content: "http://example.test/movie.mkv",
            metaData: id === "1" ? "Rating: 7.1/10" : "Rating: 1.0/10",
          },
        };
      },
    },
  };
  const posts = await getSearchPosts({
    searchQuery: "Rated",
    page: 1,
    providerValue: "circleftp",
    signal: undefined,
    providerContext,
  });
  // List rating wins over the metadata one; metadata fills the gap.
  assert.deepEqual(
    posts.map((post) => post.cornerTag),
    ["7.1★", "9.0★"],
  );
});

test("getMeta returns rating and imdbId when the API carries them", async () => {
  const meta = await getMeta({
    link: "42",
    providerContext: contextWith({
      name: "Example Movie",
      image: "/poster.jpg",
      type: "singleVideo",
      content: "http://example.test/movie.mkv",
      imdb_id: "tt1234567",
      metaData: "IMDb: 8.4",
    }),
  });
  assert.equal(meta.rating, "8.4");
  assert.equal(meta.imdbId, "tt1234567");

  const unrated = await getMeta({
    link: "43",
    providerContext: contextWith({
      name: "Unrated Movie",
      type: "singleVideo",
      content: "http://example.test/movie.mkv",
    }),
  });
  assert.equal(unrated.rating, undefined);
  assert.equal(unrated.imdbId, "");
});
