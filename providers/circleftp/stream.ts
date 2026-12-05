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

function qualityFromLink(link: string): string | undefined {
  const lower = link.toLowerCase();
  if (lower.includes("2160") || lower.includes("4k")) return "2160";
  if (lower.includes("1440")) return "1440";
  if (lower.includes("1080")) return "1080";
  if (lower.includes("720")) return "720";
  if (lower.includes("480")) return "480";
  if (lower.includes("360")) return "360";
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
