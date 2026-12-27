import { Post, ProviderContext } from "../types";
import { extractRating, fetchApi, isAbortError, mediaUrl } from "./_api";
import { catalog } from "./catalog";

// The "Latest" catalog row uses filter "80", which is CircleFTP's mixed
// feed: movies and series arrive together with games, apps and courses.
// To keep Latest video-only, never query that mixed feed. Instead query
// each video category from catalog.ts on its own and merge the results.
// The category list is derived from catalog.ts (every filter except
// "80" Latest) so the two can never drift apart.
//
// Search cannot do the same: combining searchTerm with categoryExact
// returns no results at all (confirmed in the app, v1.2.4), so Search
// runs a plain search and then drops non-video posts one by one using
// each post's metadata (see checkVideoPost below).
const LATEST_FILTER = "80";
const VIDEO_CATEGORY_FILTERS = catalog
  .map((entry) => entry.filter)
  .filter((filter) => filter !== LATEST_FILTER);

// Cap on simultaneous per-result metadata checks in Search, so a full
// page of results does not fire 30 API calls at once.
const SEARCH_CHECK_CONCURRENCY = 6;

function mapPost(item: any, apiBase: string, ratingOverride?: string): Post {
  // Poster-corner badge (e.g. "7.5★"), only when CircleFTP's own data
  // carries a rating. No rating in the API response means no badge,
  // never an invented score.
  const rating = ratingOverride ?? extractRating(item);
  return {
    title: item?.name || item?.title || "Unknown",
    link: String(item?.id ?? item?._id ?? item?.postId ?? ""),
    image: mediaUrl(item?.image || item?.imageSm, apiBase) || "",
    ...(rating ? { cornerTag: `${rating}★` } : {}),
  };
}

function extractPosts(data: any): any[] {
  const posts = data?.posts ?? data?.data ?? data;
  return Array.isArray(posts) ? posts : [];
}

// Drop posts Vega cannot open (empty link) and duplicates, keeping the
// first occurrence and the original order.
function dedupePosts(posts: Post[]): Post[] {
  const seen = new Set<string>();
  return posts.filter((post) => {
    if (!post.link) return false;
    const key = post.link || `${post.title}|${post.image}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Same cleanup for raw API items, before Search spends a metadata
// check on each one.
function dedupeItems(items: any[], apiBase: string): any[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const post = mapPost(item, apiBase);
    if (!post.link) return false;
    const key = post.link || `${post.title}|${post.image}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Run an async check over items with a concurrency cap, preserving
// result order. A rejection (e.g. Vega cancelling) propagates.
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  task: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await task(items[index], index);
      }
    }
  );
  await Promise.all(workers);
  return results;
}

// Newest-first score for merging category results, when the API gives us
// something to sort by: a date field if present, else a numeric id, else
// the timestamp embedded in a Mongo ObjectId. Returns undefined when the
// item carries none of those; merging then keeps category rank order.
function itemScore(item: any): number | undefined {
  const dateValue =
    item?.createdAt ?? item?.created_at ?? item?.date ?? item?.uploadDate;
  if (dateValue != null) {
    const time = new Date(dateValue).getTime();
    if (Number.isFinite(time)) return time / 1000;
  }
  const id = item?.id ?? item?._id ?? item?.postId;
  if (typeof id === "number" && Number.isFinite(id)) return id;
  if (typeof id === "string") {
    if (/^\d+$/.test(id)) return Number(id);
    if (/^[0-9a-f]{24}$/i.test(id)) return parseInt(id.slice(0, 8), 16);
  }
  return undefined;
}

// Merge per-category results into one video-only list: interleave by
// rank within each category, drop duplicates (a title can sit in more
// than one category), then sort newest first when scores allow it.
function mergeCategoryPosts(
  results: { items: any[]; base: string }[],
  limit: number
): Post[] {
  const interleaved: { item: any; base: string }[] = [];
  const maxRank = Math.max(0, ...results.map((r) => r.items.length));
  for (let rank = 0; rank < maxRank; rank++) {
    for (const result of results) {
      const item = result.items[rank];
      if (item) interleaved.push({ item, base: result.base });
    }
  }

  const seen = new Set<string>();
  const unique = interleaved.filter(({ item, base }) => {
    const post = mapPost(item, base);
    if (!post.link) return false;
    const key = post.link || `${post.title}|${post.image}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  unique.sort((a, b) => {
    const scoreA = itemScore(a.item);
    const scoreB = itemScore(b.item);
    if (scoreA == null || scoreB == null) return 0;
    return scoreB - scoreA;
  });

  return unique.slice(0, limit).map(({ item, base }) => mapPost(item, base));
}

async function fetchCategoryPosts(
  pathForCategory: (filter: string) => string,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<{ items: any[]; base: string }[]> {
  const settled = await Promise.allSettled(
    VIDEO_CATEGORY_FILTERS.map(async (filter) => {
      const { data, base } = await fetchApi(
        pathForCategory(filter),
        providerContext,
        signal
      );
      return { items: extractPosts(data), base };
    })
  );
  // One failing category should not blank the whole row, but a
  // cancellation by Vega must propagate instead of returning partials.
  for (const result of settled) {
    if (result.status === "rejected" && isAbortError(result.reason, signal)) {
      throw result.reason;
    }
  }
  if (signal?.aborted) throw new Error("Request aborted");
  return settled
    .filter(
      (result): result is PromiseFulfilledResult<{ items: any[]; base: string }> =>
        result.status === "fulfilled"
    )
    .map((result) => result.value);
}

// --- Video-only Search -------------------------------------------------
// A post is dropped only on positive evidence that it is not a video: a
// known non-video type, an obvious course title, or metadata whose
// content is an archive/installer instead of a playable file or
// episodes. Anything inconclusive is kept, so Search never goes empty
// just because the metadata shape surprised us.
const NON_VIDEO_TYPE =
  /game|software|app|application|course|tutorial|ebook|book|music|audio|album|wallpaper|font|plugin|template/i;
const VIDEO_TYPE =
  /singlevideo|multivideo|movie|series|season|episode|video|anime|documentary|wwe|tv/i;
const VIDEO_FILE = /\.(mkv|mp4|avi|mov|webm|m4v|ts|wmv|flv)(\?|#|$)/i;
const NON_VIDEO_FILE =
  /\.(zip|rar|7z|iso|exe|msi|apk|dmg|pkg|torrent|bin|img)(\?|#|$)/i;
const COURSE_TITLE = /^\[(udemy|coursera|skillshare|linkedin learning)\]/i;

function contentUrls(data: any): string[] {
  const urls: string[] = [];
  const collect = (value: unknown) => {
    if (typeof value === "string" && value.trim()) urls.push(value.trim());
  };
  if (typeof data?.content === "string") collect(data.content);
  collect(data?.content?.url);
  collect(data?.content?.link);
  if (Array.isArray(data?.content)) {
    for (const season of data.content) {
      const episodes = Array.isArray(season?.episodes) ? season.episodes : [];
      for (const episode of episodes) {
        collect(episode?.link);
        collect(episode?.url);
      }
    }
  }
  return urls;
}

function looksNonVideo(item: any): boolean {
  const title = String(item?.name || item?.title || "");
  if (COURSE_TITLE.test(title)) return true;
  const type = typeof item?.type === "string" ? item.type : "";
  return Boolean(type) && NON_VIDEO_TYPE.test(type) && !VIDEO_TYPE.test(type);
}

// Search already fetches each result's metadata to drop non-videos, so
// that same response is also where a rating can come from when the
// list item itself has none. Latest/category rows do not pay for a
// metadata call per poster; they only show a rating the list carries.
async function checkVideoPost(
  item: any,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<{ keep: boolean; rating?: string }> {
  const itemRating = extractRating(item);
  if (looksNonVideo(item)) return { keep: false };

  const id = item?.id ?? item?._id ?? item?.postId;
  if (id == null || id === "") return { keep: true, rating: itemRating };

  try {
    const { data } = await fetchApi(
      `/api/posts/${encodeURIComponent(String(id))}`,
      providerContext,
      signal,
      6000
    );
    if (looksNonVideo(data)) return { keep: false };
    const rating = itemRating ?? extractRating(data);

    const urls = contentUrls(data);
    if (urls.some((url) => VIDEO_FILE.test(url))) return { keep: true, rating };
    // Episodes/seasons only exist on series posts.
    if (
      Array.isArray(data?.content) &&
      data.content.some((season: any) => Array.isArray(season?.episodes))
    ) {
      return { keep: true, rating };
    }
    if (urls.length > 0 && urls.every((url) => NON_VIDEO_FILE.test(url))) {
      return { keep: false };
    }
    const type = typeof data?.type === "string" ? data.type : "";
    if (type && VIDEO_TYPE.test(type)) return { keep: true, rating };
    // No evidence either way: keep it rather than blanking Search.
    return { keep: true, rating };
  } catch (e) {
    // Vega cancelled: propagate. Any other metadata failure keeps the
    // result instead of hiding it.
    if (isAbortError(e, signal)) throw e;
    return { keep: true, rating: itemRating };
  }
}

export const getPosts = async function ({
  filter,
  page,
  signal,
  providerContext,
}: {
  filter: string;
  page: number;
  providerValue: string;
  signal: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Post[]> {
  try {
    const pageNum = Math.max(1, page || 1);

    if (filter === LATEST_FILTER) {
      // Video-only Latest: newest few from every video category, merged.
      const results = await fetchCategoryPosts(
        (category) =>
          `/api/posts?categoryExact=${encodeURIComponent(
            category
          )}&page=${pageNum}&order=desc&limit=3`,
        providerContext,
        signal
      );
      return mergeCategoryPosts(results, 24);
    }

    const path = `/api/posts?categoryExact=${encodeURIComponent(
      filter
    )}&page=${pageNum}&order=desc&limit=24`;

    const { data, base } = await fetchApi(path, providerContext, signal);
    const posts = extractPosts(data);
    return dedupePosts(posts.map((item) => mapPost(item, base)));
  } catch (e) {
    if (isAbortError(e, signal)) throw e;
    console.error("CircleFTP getPosts error:", e);
    return [];
  }
};

export const getSearchPosts = async function ({
  searchQuery,
  page,
  signal,
  providerContext,
}: {
  searchQuery: string;
  page: number;
  providerValue: string;
  signal: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Post[]> {
  try {
    const query = searchQuery?.trim();
    if (!query) return [];

    const pageNum = Math.max(1, page || 1);

    // Plain search (searchTerm + categoryExact returns nothing), then
    // drop games/apps/courses by checking each result's metadata.
    const path = `/api/posts?searchTerm=${encodeURIComponent(
      query
    )}&order=desc&page=${pageNum}&limit=30`;

    const { data, base } = await fetchApi(path, providerContext, signal);
    // Dedupe/drop unopenable results first so no metadata check is
    // wasted on them, then check with a concurrency cap.
    const items = dedupeItems(extractPosts(data), base);
    const checks = await mapWithConcurrency(
      items,
      SEARCH_CHECK_CONCURRENCY,
      (item) => checkVideoPost(item, providerContext, signal)
    );
    return items
      .map((item, index) => ({ item, check: checks[index] }))
      .filter(({ check }) => check.keep)
      .map(({ item, check }) => mapPost(item, base, check.rating));
  } catch (e) {
    if (isAbortError(e, signal)) throw e;
    console.error("CircleFTP getSearchPosts error:", e);
    return [];
  }
};
