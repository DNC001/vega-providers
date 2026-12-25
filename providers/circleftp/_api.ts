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
