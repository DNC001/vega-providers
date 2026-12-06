import { Info, ProviderContext, Link } from "../types";

const API_BASES = [
  "http://new.circleftp.net:5000",
  "http://15.1.1.50:5000",
];

type ApiResult = { data: any; base: string };

async function fetchApi(
  path: string,
  providerContext: ProviderContext
): Promise<ApiResult> {
  const { axios } = providerContext;
  let lastError: any;

  for (const base of API_BASES) {
    try {
      const url = `${base}${path.startsWith("/") ? path : `/${path}`}`;
      const res = await axios.get(url, {
        timeout: 15000,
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

function directUrl(value: unknown, apiBase: string): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  return raw.startsWith("/") ? `${apiBase}${raw}` : `${apiBase}/${raw}`;
}

export const getMeta = async function ({
  link,
  providerContext,
}: {
  link: string;
  providerContext: ProviderContext;
}): Promise<Info> {
  try {
    const { data, base } = await fetchApi(`/api/posts/${encodeURIComponent(link)}`, providerContext);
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

    return {
      title,
      synopsis: synopsis.trim() || (year ? `Release year: ${year}` : ""),
      image: image || "",
      imdbId: "",
      type: isSeries ? "series" : "movie",
      linkList,
    };
  } catch (e) {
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
