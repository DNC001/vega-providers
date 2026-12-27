import { Info, ProviderContext, Link } from "../types";
import {
  extractImdbId,
  extractRating,
  fetchApi,
  isAbortError,
  mediaUrl,
} from "./_api";

function directUrl(value: unknown, apiBase: string): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  // Protocol-relative ("//host/path"): pin http (the API base scheme)
  // instead of prefixing the API base onto the host.
  if (raw.startsWith("//")) return `http:${raw}`;
  return raw.startsWith("/") ? `${apiBase}${raw}` : `${apiBase}/${raw}`;
}

export const getMeta = async function ({
  link,
  signal,
  providerContext,
}: {
  link: string;
  signal?: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Info> {
  try {
    const { data, base } = await fetchApi(
      `/api/posts/${encodeURIComponent(link)}`,
      providerContext,
      signal
    );
    const title = data?.name || data?.title || "Unknown";
    const image = mediaUrl(data?.image || data?.imageSm, base);
    const year = data?.year
      ? String(data.year).replace(/\D/g, "").slice(0, 4)
      : undefined;
    const quality = data?.quality || "";
    const runtime = data?.watchTime || "";
    const metaText = data?.metaData || "";

    let synopsis = "";
    if (quality) synopsis += `Quality: ${quality}\n`;
    if (runtime) synopsis += `Runtime: ${runtime}\n`;
    if (metaText) synopsis += metaText;

    const seasons = Array.isArray(data?.content) ? data.content : [];
    const isSeries =
      data?.type !== "singleVideo" &&
      seasons.some((season: any) => Array.isArray(season?.episodes));
    const linkList: Link[] = [];

    if (isSeries) {
      seasons.forEach((season: any, sIdx: number) => {
        const seasonName = season?.seasonName || `Season ${sIdx + 1}`;
        const directLinks = (Array.isArray(season?.episodes) ? season.episodes : [])
          .map((ep: any, eIdx: number) => ({
            title: ep?.title || ep?.name || `Episode ${eIdx + 1}`,
            link: directUrl(ep?.link || ep?.url, base),
            type: "series" as const,
          }))
          .filter((ep: any) => ep.link);

        if (directLinks.length > 0) {
          linkList.push({
            title: seasonName,
            directLinks,
            quality: quality || undefined,
          });
        }
      });
    } else {
      const rawContent =
        typeof data?.content === "string"
          ? data.content
          : data?.content?.url || data?.content?.link || "";
      const contentUrl = directUrl(rawContent, base);
      if (contentUrl) {
        linkList.push({
          title: quality || "Play",
          directLinks: [{ title, link: contentUrl, type: "movie" }],
          quality: quality || undefined,
        });
      }
    }

    const rating = extractRating(data);
    return {
      title,
      synopsis: synopsis.trim() || (year ? `Release year: ${year}` : ""),
      image: image || "",
      imdbId: extractImdbId(data),
      type: isSeries ? "series" : "movie",
      ...(rating ? { rating } : {}),
      linkList,
    };
  } catch (e) {
    // Vega cancelled: propagate instead of showing "Error loading".
    if (isAbortError(e, signal)) throw e;
    console.error("CircleFTP getMeta error:", e);
    return {
      title: "Error loading",
      synopsis: "Failed to fetch metadata from CircleFTP API. Confirm that you are connected to a supported BDIX network.",
      image: "",
      imdbId: "",
      type: "movie",
      linkList: [],
    };
  }
};
