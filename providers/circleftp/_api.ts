import { ProviderContext } from "../types";

// Shared CircleFTP API helper for meta.ts and posts.ts. Files starting
// with "_" are helpers, not provider entry points: build.mjs bundles
// them into the entry points that import them instead of emitting a
// separate dist bundle.
const API_BASES = ["http://new.circleftp.net:5000"];

// One timeout for every API call (the per-result metadata check in
// Search passes a shorter one explicitly).
export const API_TIMEOUT_MS = 12000;

export type ApiResult = { data: any; base: string };

// True when Vega cancelled the request (as opposed to a real API
// failure). Callers rethrow these instead of swallowing them into an
// empty list / error placeholder, so a cancelled screen stays cancelled.
export function isAbortError(error: any, signal?: AbortSignal): boolean {
  return (
    Boolean(signal?.aborted) ||
    error?.name === "AbortError" ||
    error?.name === "CanceledError" ||
    error?.code === "ERR_CANCELED"
  );
}

export async function fetchApi(
  path: string,
  providerContext: ProviderContext,
  signal?: AbortSignal,
  timeout = API_TIMEOUT_MS
): Promise<ApiResult> {
  const { axios } = providerContext;
  let lastError: any;

  for (const base of API_BASES) {
    // The caller (Vega) cancelled: stop instead of trying more bases.
    if (signal?.aborted) throw lastError || new Error("Request aborted");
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
      if (isAbortError(e, signal)) throw e;
      lastError = e;
    }
  }
  throw lastError || new Error("All CircleFTP API endpoints failed");
}

// Rating extraction, only from data CircleFTP itself returns. The API
// shape is not documented and cannot be checked from outside BDIX, so
// this looks at the field names such APIs commonly use, plus an
// explicitly labelled rating inside free-text metadata ("IMDb: 7.5").
// Anything that is not a plausible 0-10 score (0, a year, "PG-13", a
// percentage) is ignored rather than shown as a fake rating.
function normalizeRating(value: unknown): string | undefined {
  let score: number | undefined;
  if (typeof value === "number" && Number.isFinite(value)) {
    score = value;
  } else if (typeof value === "string") {
    const match = value
      .trim()
      .match(/^(\d+(?:\.\d+)?)\s*(?:\/\s*10|★|stars?)?$/i);
    if (match) score = Number(match[1]);
  }
  if (score == null || score <= 0 || score > 10) return undefined;
  return score.toFixed(1);
}

function ratingFromText(text: unknown): string | undefined {
  if (typeof text !== "string" || !text.trim()) return undefined;
  const labelled = text.match(
    /\b(?:imdb|tmdb|rating)\b\s*(?:rating)?\s*[:\-]?\s*(\d+(?:\.\d+)?)\s*(?:\/\s*10)?/i
  );
  if (labelled) return normalizeRating(labelled[1]);
  const starred = text.match(/★\s*(\d+(?:\.\d+)?)/);
  return starred ? normalizeRating(starred[1]) : undefined;
}

export function extractRating(item: any): string | undefined {
  if (!item || typeof item !== "object") return undefined;
  const direct = [
    item.rating,
    item.imdbRating,
    item.imdb_rating,
    item.tmdbRating,
    item.tmdb_rating,
    item.vote_average,
    item.voteAverage,
    item.averageRating,
    item.score,
    item.ratings?.imdb,
    item.ratings?.tmdb,
    item.ratings?.rating,
    item.imdb?.rating,
    item.tmdb?.rating,
    item.meta?.rating,
    item.metadata?.rating,
  ];
  for (const value of direct) {
    const rating = normalizeRating(value);
    if (rating) return rating;
  }
  for (const text of [item.metaData, item.description, item.synopsis, item.overview]) {
    const rating = ratingFromText(text);
    if (rating) return rating;
  }
  return undefined;
}

export function extractImdbId(item: any): string {
  if (!item || typeof item !== "object") return "";
  const candidates = [
    item.imdbId,
    item.imdb_id,
    item.imdbID,
    item.imdb?.id,
    item.meta?.imdbId,
    item.metadata?.imdbId,
  ];
  for (const value of candidates) {
    if (typeof value === "string" && /^tt\d{7,}$/.test(value.trim())) {
      return value.trim();
    }
  }
  return "";
}

export function mediaUrl(
  value: unknown,
  apiBase: string
): string | undefined {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return undefined;
  if (/^https?:\/\//i.test(raw)) return raw;
  // Protocol-relative ("//host/path"): the API base is http, so pin
  // that scheme instead of prefixing the API base onto the host.
  if (raw.startsWith("//")) return `http:${raw}`;
  if (raw.startsWith("/")) return `${apiBase}${raw}`;
  return `${apiBase}/uploads/${raw}`;
}
