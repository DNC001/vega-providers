import { Post, ProviderContext } from "../types";

const API_BASES = [
  "http://new.circleftp.net:5000",
  "http://15.1.1.50:5000",
];

type ApiResult = { data: any; base: string };

async function fetchApi(
  path: string,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<ApiResult> {
  const { axios } = providerContext;
  let lastError: any;

  for (const base of API_BASES) {
    try {
      const url = `${base}${path.startsWith("/") ? path : `/${path}`}`;
      const res = await axios.get(url, {
        signal,
        timeout: 12000,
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

function viewCount(item: any): number {
  const value =
    item?.views ??
    item?.viewCount ??
    item?.view_count ??
    item?.totalViews ??
    item?.watchCount;
  const count = Number(value);
  return Number.isFinite(count) ? count : 0;
}

function extractPosts(data: any): any[] {
  const posts = data?.posts ?? data?.data ?? data;
  return Array.isArray(posts) ? posts : [];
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
    const path =
      filter === "80"
        ? `/api/posts?page=${pageNum}&order=desc&sortBy=views&limit=100`
        : `/api/posts?categoryExact=${encodeURIComponent(
            filter
          )}&page=${pageNum}&order=desc&limit=24`;

    const { data, base } = await fetchApi(path, providerContext, signal);
    const posts = extractPosts(data);
    if (filter === "80") posts.sort((a, b) => viewCount(b) - viewCount(a));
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
    const path = `/api/posts?searchTerm=${encodeURIComponent(
      query
    )}&order=desc&page=${pageNum}&limit=30`;

    const { data, base } = await fetchApi(path, providerContext, signal);
    return extractPosts(data).map((item) => mapPost(item, base));
  } catch (e) {
    console.error("CircleFTP getSearchPosts error:", e);
    return [];
  }
};
