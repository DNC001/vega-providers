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

function firstValue(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

function cleanText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+\n/g, "\n")
    .replace(/\n\s+/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function stringList(...values: unknown[]): string[] {
  const result: string[] = [];
  const add = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(add);
      return;
    }
    if (typeof value === "string") {
      value
        .split(/[,|]/)
        .map((item) => cleanText(item))
        .filter(Boolean)
        .forEach((item) => result.push(item));
      return;
    }
    if (value && typeof value === "object") {
      const item = value as any;
      add(item.name || item.title || item.label || item.value);
    }
  };
  values.forEach(add);
  return Array.from(new Set(result));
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

function releaseYear(data: any): string {
  const raw = firstValue(
    data?.year,
    data?.releaseYear,
    data?.release_date,
    data?.releaseDate,
    data?.date
  );
  const match = raw.match(/(?:19|20)\d{2}/);
  return match?.[0] || "";
}

function buildSynopsis(data: any, year: string, quality: string, runtime: string): string {
  const description = cleanText(
    firstValue(
      data?.description,
      data?.synopsis,
      data?.overview,
      data?.plot,
      data?.story,
      data?.summary,
      data?.metaData
    )
  );
  const details: string[] = [];
  if (year) details.push(`Release year: ${year}`);
  if (quality) details.push(`Quality: ${quality}`);
  if (runtime) details.push(`Runtime: ${runtime}`);
  return [...details, description].filter(Boolean).join("\n\n");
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
    const title = firstValue(data?.name, data?.title, data?.movieName) || "Unknown";
    const image = mediaUrl(data?.image || data?.imageSm || data?.poster || data?.thumbnail, base) || "";
    const year = releaseYear(data);
    const quality = firstValue(data?.quality, data?.videoQuality, data?.resolution);
    const runtime = firstValue(data?.watchTime, data?.runtime, data?.duration);
    const tags = stringList(
      data?.genres,
      data?.genre,
      data?.category,
      data?.categories,
      data?.language,
      data?.languages
    );
    const cast = stringList(
      data?.cast,
      data?.actors,
      data?.starring,
      data?.stars,
      data?.director ? `Director: ${data.director}` : ""
    );
    const rating = firstValue(data?.rating, data?.imdbRating, data?.score, data?.voteAverage);
    const webUrl = directUrl(data?.webUrl || data?.pageUrl || data?.url, base) || undefined;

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
            link: directUrl(ep?.link || ep?.url || ep?.file, base),
            type: "series" as const,
            description: cleanText(ep?.description || ep?.synopsis),
            image: mediaUrl(ep?.image || ep?.thumbnail, base),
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
          : data?.content?.url || data?.content?.link || data?.content?.file || data?.videoUrl || data?.streamUrl || "";
      const contentUrl = directUrl(rawContent, base);
      if (contentUrl) {
        linkList.push({
          title: quality || "Play",
          directLinks: [{ title, link: contentUrl, type: "movie", image }],
          quality: quality || undefined,
        });
      }
    }

    return {
      title,
      synopsis: buildSynopsis(data, year, quality, runtime),
      image,
      poster: image,
      imdbId: firstValue(data?.imdbId, data?.imdb_id),
      tmdbId: firstValue(data?.tmdbId, data?.tmdb_id) || undefined,
      type: isSeries ? "series" : "movie",
      tags: tags.length ? tags : undefined,
      cast: cast.length ? cast : undefined,
      rating: rating || undefined,
      webUrl,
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
