import { Stream, ProviderContext } from "../types";

function streamType(link: string): string {
  const clean = link.split("?")[0].split("#")[0].toLowerCase();
  const match = clean.match(/\.([a-z0-9]{2,5})$/);
  const extension = match?.[1];
  if (extension === "m3u8") return "hls";
  if (extension === "mpd") return "dash";
  if (extension === "mkv") return "mkv";
  if (extension === "webm") return "webm";
  if (extension === "avi") return "avi";
  if (extension === "mov") return "mov";
  if (extension === "ts") return "ts";
  return "mp4";
}

// Quality must appear as its own token, not as digits buried inside an
// id or hash: "movie.720p.mkv", "/720p/movie.mkv", "1920x1080" and
// "movie-4K.mkv" count, but "id720123.mkv" or "abc720def.mkv" do not.
// The query string is ignored so tokens in ids/signatures cannot match.
function qualityFromLink(link: string): string | undefined {
  let path = link.split("?")[0].split("#")[0].toLowerCase();
  try {
    path = decodeURIComponent(path);
  } catch {
    // Keep the raw path if it is not valid percent-encoding.
  }

  const resolutions: [RegExp, string][] = [
    [/(^|[^0-9])3840x2160(?![0-9])/, "2160"],
    [/(^|[^0-9])2560x1440(?![0-9])/, "1440"],
    [/(^|[^0-9])1920x1080(?![0-9])/, "1080"],
    [/(^|[^0-9])1280x720(?![0-9])/, "720"],
    [/(^|[^0-9])854x480(?![0-9])/, "480"],
    [/(^|[^0-9])640x360(?![0-9])/, "360"],
  ];
  for (const [pattern, quality] of resolutions) {
    if (pattern.test(path)) return quality;
  }

  // "720p" style, or a bare number delimited by non-alphanumerics.
  const token = (value: string) =>
    new RegExp(
      `${value}p(?![0-9a-z])|(^|[^0-9a-z])${value}([^0-9a-z]|$)`
    );
  if (token("2160").test(path) || /4k(?![0-9a-z])/.test(path))
    return "2160";
  if (token("1440").test(path)) return "1440";
  if (token("1080").test(path)) return "1080";
  if (token("720").test(path)) return "720";
  if (token("480").test(path)) return "480";
  if (token("360").test(path)) return "360";
  return undefined;
}

export const getStream = async function ({
  link,
}: {
  link: string;
  type: string;
  signal?: AbortSignal;
  providerContext: ProviderContext;
  isDownload?: boolean;
}): Promise<Stream[]> {
  const cleanLink = typeof link === "string" ? link.trim() : "";
  if (!/^https?:\/\//i.test(cleanLink)) return [];

  return [
    {
      server: "CircleFTP",
      link: cleanLink,
      type: streamType(cleanLink),
      quality: qualityFromLink(cleanLink),
    },
  ];
};
