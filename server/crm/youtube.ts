// YouTube reels → leads. Shorts can't carry clickable links, so each reel gets a short code shown
// on screen ("WhatsApp KOK12 to …"). Codes attribute WhatsApp messages, form fills and comments to
// the reel and its project. Optional: comment autopilot via the YouTube Data API.
import type { Reel, Settings } from "./defaults";
import { normalizeText } from "./engine";

export function videoIdFromUrl(url: string | null | undefined): string | null {
  const u = String(url ?? "").trim();
  if (!u) return null;
  const m = u.match(/(?:shorts\/|youtu\.be\/|[?&]v=|embed\/|live\/)([\w-]{11})/);
  if (m) return m[1];
  return /^[\w-]{11}$/.test(u) ? u : null;
}

/** e.g. "Kokapet" + taken codes → "KOK12". */
export function makeReelCode(seed: string, taken: string[]) {
  const letters = normalizeText(seed).replace(/[^a-z]/g, "").slice(0, 3).toUpperCase().padEnd(3, "X");
  for (let n = 1; n < 1000; n++) {
    const code = `${letters}${String(n).padStart(2, "0")}`;
    if (!taken.includes(code)) return code;
  }
  return `${letters}${Date.now() % 100000}`;
}

/** Finds an active reel code typed anywhere in a message ("hi saw kok12 on youtube"). */
export function findReel(text: string | null | undefined, reels: Reel[]): Reel | undefined {
  const t = ` ${String(text ?? "").toUpperCase().replace(/[^A-Z0-9]+/g, " ")} `;
  return reels.filter((r) => r.active).find((r) => t.includes(` ${r.code} `));
}

export function whatsappLink(settings: Pick<Settings, "companyWhatsApp">, reel: Reel) {
  const digits = settings.companyWhatsApp.replace(/\D/g, "");
  if (!digits) return null;
  const text = `Hi, I saw ${reel.code} on YouTube (${reel.title}). Please share details.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

const PHONE_RE = /(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/;
const INTEREST_RE = /\b(price|cost|rate|budget|interested|intrest|details?|location|address|contact|number|call|whatsapp|visit|site visit|available|availability|bhk|emi|loan|how much|kitna|kya rate|enquiry|inquiry|brochure|floor plan)\b|\?/i;

export type CommentAction = { kind: "lead"; phone: string } | { kind: "reply" } | { kind: "ignore" };

/** Decide what to do with a viewer comment. */
export function classifyComment(text: string): CommentAction {
  const phone = text.match(PHONE_RE)?.[0];
  if (phone) return { kind: "lead", phone };
  if (INTEREST_RE.test(text) && text.trim().length >= 3) return { kind: "reply" };
  return { kind: "ignore" };
}

// ---------------------------------------------------------------- YouTube Data API (optional)

export function youtubeConfigured() {
  return Boolean(process.env.YOUTUBE_CLIENT_ID && process.env.YOUTUBE_CLIENT_SECRET && process.env.YOUTUBE_REFRESH_TOKEN);
}

let cachedToken: { value: string; exp: number } | null = null;
async function accessToken() {
  if (cachedToken && cachedToken.exp > Date.now() + 60_000) return cachedToken.value;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.YOUTUBE_CLIENT_ID!,
      client_secret: process.env.YOUTUBE_CLIENT_SECRET!,
      refresh_token: process.env.YOUTUBE_REFRESH_TOKEN!,
      grant_type: "refresh_token",
    }),
  });
  const json = (await res.json()) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !json.access_token) throw new Error(json.error_description ?? `OAuth HTTP ${res.status}`);
  cachedToken = { value: json.access_token, exp: Date.now() + (json.expires_in ?? 3600) * 1000 };
  return cachedToken.value;
}

export type YtComment = { threadId: string; author: string; authorChannelId: string | null; text: string; replyCount: number; publishedAt: string };

export async function listComments(videoId: string): Promise<YtComment[]> {
  const token = await accessToken();
  const res = await fetch(`https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&videoId=${encodeURIComponent(videoId)}&maxResults=50&order=time&textFormat=plainText`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const json = (await res.json()) as { items?: any[]; error?: { message?: string } };
  if (!res.ok) throw new Error(json.error?.message ?? `YouTube HTTP ${res.status}`);
  return (json.items ?? []).map((t) => {
    const c = t.snippet?.topLevelComment?.snippet ?? {};
    return {
      threadId: t.id,
      author: c.authorDisplayName ?? "YouTube viewer",
      authorChannelId: c.authorChannelId?.value ?? null,
      text: c.textOriginal ?? c.textDisplay ?? "",
      replyCount: t.snippet?.totalReplyCount ?? 0,
      publishedAt: c.publishedAt,
    };
  });
}

export async function replyToComment(threadId: string, text: string) {
  const token = await accessToken();
  const res = await fetch("https://www.googleapis.com/youtube/v3/comments?part=snippet", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ snippet: { parentId: threadId, textOriginal: text } }),
  });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: { message?: string } }).error?.message ?? `YouTube HTTP ${res.status}`);
}
