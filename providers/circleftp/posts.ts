import { Post, ProviderContext } from "../types";

const API_BASES = ["http://new.circleftp.net:5000"];

// The "Latest" catalog row uses filter "80", which is CircleFTP's mixed
// feed: movies and series arrive together with games, apps and courses.
// To keep Latest video-only, never query that mixed feed. Instead query
// each video category from catalog.ts on its own and merge the results.
// Keep this list in sync with catalog.ts: every catalog filter except
// "80" (Latest) belongs here.
//
// Search cannot do the same: combining searchTerm with categoryExact
// returns no results at all (confirmed in the app, v1.2.4), so Search
// runs a plain search and then drops non-video posts one by one using
// each post's metadata (see isVideoPost below).
const LATEST_FILTER = "80";
const VIDEO_CATEGORY_FILTERS = [
  "6", // English Movies
  "9", // English & Foreign TV Series
  "22", // Dubbed TV Series
  "2", // Hindi Movies
  "5", // Hindi TV Serials
  "238", // Indian TV Show
  "7", // Hindi Dubbed Movies
  "8", // Foreign Language Movies
  "3", // South Indian Dubbed Movies
  "4", // South Indian Movies
  "1", // Animation Movies
  "20", // Animation Dubbed Movies
  "21", // Anime Series
  "85", // Documentary
  "15", // WWE
];

type ApiResult = { data: any; base: string };

async function fetchApi(
  path: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
  timeout = 12000
): Promise<ApiResult> {
  const { axios } = providerContext;
  let lastError: any;

  for (const base of API_BASES) {
    try {
      const url = `${base}${path.startsWith("/") ? path : `/${path}`}`;
      const res = await axios.get(url, {
        signal,
        timeout,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
          Accept: "application/json",
        },
      });
      if (res?.data) return { data: res.data, base };
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError || new Error("All CircleFTP API endpoints failed");
}

function mediaUrl(value: unknown, apiBase: string): string | undefined {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return undefined;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith("/")) return `${apiBase}${raw}`;
  return `${apiBase}/uploads/${raw}`;
}

function mapPost(item: any, apiBase: string): Post {
  return {
    title: item?.name || item?.title || "Unknown",
    link: String(item?.id ?? item?._id ?? item?.postId ?? ""),
    image: mediaUrl(item?.image || item?.imageSm, apiBase) || "",
  };
}

function extractPosts(data: any): any[] {
  const posts = data?.posts ?? data?.data ?? data;
  return Array.isArray(posts) ? posts : [];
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
  // One failing category should not blank the whole row.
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

async function isVideoPost(
  item: any,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<boolean> {
  if (looksNonVideo(item)) return false;

  const id = item?.id ?? item?._id ?? item?.postId;
  if (id == null || id === "") return true;

  try {
    const { data } = await fetchApi(
      `/api/posts/${encodeURIComponent(String(id))}`,
      providerContext,
      signal,
      6000
    );
    if (looksNonVideo(data)) return false;

    const urls = contentUrls(data);
    if (urls.some((url) => VIDEO_FILE.test(url))) return true;
    // Episodes/seasons only exist on series posts.
    if (
      Array.isArray(data?.content) &&
      data.content.some((season: any) => Array.isArray(season?.episodes))
    ) {
      return true;
    }
    if (urls.length > 0 && urls.every((url) => NON_VIDEO_FILE.test(url))) {
      return false;
    }
    const type = typeof data?.type === "string" ? data.type : "";
    if (type && VIDEO_TYPE.test(type)) return true;
    // No evidence either way: keep it rather than blanking Search.
    return true;
  } catch (e) {
    // Metadata check failed; keep the result instead of hiding it.
    return true;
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
    return posts.map((item) => mapPost(item, base));
  } catch (e) {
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
    const items = extractPosts(data);
    const checks = await Promise.all(
      items.map((item) => isVideoPost(item, providerContext, signal))
    );
    return items
      .filter((_, index) => checks[index])
      .map((item) => mapPost(item, base));
  } catch (e) {
    console.error("CircleFTP getSearchPosts error:", e);
    return [];
  }
};
