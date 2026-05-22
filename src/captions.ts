import { YoutubeTranscript } from "youtube-transcript";
import type { CaptionsResult } from "./types.js";

export function extractVideoId(url: string): string | null {
  const patterns = [
    /[?&]v=([a-zA-Z0-9_-]{11})/,
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/v\/([a-zA-Z0-9_-]{11})/,
  ];
  for (const re of patterns) {
    const m = url.match(re);
    if (m) return m[1];
  }
  if (/^[a-zA-Z0-9_-]{11}$/.test(url.trim())) return url.trim();
  return null;
}

async function getVideoTitle(videoId: string): Promise<string> {
  try {
    const r = await fetch(
      `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`
    );
    if (!r.ok) return "";
    const d = (await r.json()) as { title?: string };
    return d.title ?? "";
  } catch {
    return "";
  }
}

async function listLanguagesFromTimedtext(videoId: string): Promise<string[]> {
  try {
    const r = await fetch(
      `https://www.youtube.com/api/timedtext?v=${videoId}&type=list`,
      { headers: { "User-Agent": "Mozilla/5.0" } }
    );
    if (!r.ok) return [];
    const xml = await r.text();
    const langs: string[] = [];
    const re = /lang_code="([^"]+)"/g;
    let m;
    while ((m = re.exec(xml)) !== null) {
      if (!langs.includes(m[1])) langs.push(m[1]);
    }
    return langs;
  } catch {
    return [];
  }
}

async function fetchTextFromTimedtext(videoId: string, lang: string): Promise<string | null> {
  try {
    const r = await fetch(
      `https://www.youtube.com/api/timedtext?v=${videoId}&lang=${lang}`,
      { headers: { "User-Agent": "Mozilla/5.0" } }
    );
    if (!r.ok) return null;
    const xml = await r.text();
    const lines: string[] = [];
    const re = /<text[^>]*>([^<]*)<\/text>/g;
    let m;
    while ((m = re.exec(xml)) !== null) {
      const t = m[1]
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/\n/g, " ")
        .trim();
      if (t) lines.push(t);
    }
    return lines.length > 0 ? lines.join(" ") : null;
  } catch {
    return null;
  }
}

async function fetchTextFromYoutubeTranscript(
  videoId: string,
  lang?: string
): Promise<string | null> {
  try {
    const opts = lang ? { lang } : {};
    const items = await YoutubeTranscript.fetchTranscript(videoId, opts);
    if (!items || items.length === 0) return null;
    return items.map((i) => i.text).join(" ");
  } catch {
    return null;
  }
}

export async function checkCaptions(
  url: string
): Promise<{ availableLanguages: string[]; videoTitle: string } | null> {
  const videoId = extractVideoId(url);
  if (!videoId) throw new Error("Invalid YouTube URL");

  const [langs, videoTitle] = await Promise.all([
    listLanguagesFromTimedtext(videoId),
    getVideoTitle(videoId),
  ]);

  if (langs.length > 0) return { availableLanguages: langs, videoTitle };

  // Timedtext list returned nothing — try actually fetching to confirm captions exist
  const text = await fetchTextFromYoutubeTranscript(videoId);
  if (text) return { availableLanguages: ["en"], videoTitle };

  return null;
}

export async function fetchCaptions(
  url: string,
  preferredLang = "en"
): Promise<CaptionsResult | null> {
  const videoId = extractVideoId(url);
  if (!videoId) throw new Error("Invalid YouTube URL");

  const [timedtextLangs, videoTitle] = await Promise.all([
    listLanguagesFromTimedtext(videoId),
    getVideoTitle(videoId),
  ]);

  const availableLanguages = timedtextLangs.length > 0 ? timedtextLangs : ["en"];

  // Pick best language to fetch
  const langToFetch =
    timedtextLangs.includes(preferredLang) ? preferredLang : timedtextLangs[0] ?? preferredLang;

  // Try timedtext direct fetch first
  if (timedtextLangs.length > 0) {
    const text = await fetchTextFromTimedtext(videoId, langToFetch);
    if (text) return { text, availableLanguages, videoTitle };
  }

  // Fallback to youtube-transcript library
  const fallbackText = await fetchTextFromYoutubeTranscript(videoId, langToFetch);
  if (fallbackText) return { text: fallbackText, availableLanguages, videoTitle };

  return null;
}
