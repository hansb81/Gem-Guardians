// 원스토어 웹 보상형 광고(docs/onestore-web.md §7). SDK의 rewarded는 지급 근거가 아니다 - 원스토어 서버 콜백으로 확인한다.
//   ad-request {kind} -> requestId(ad_views pending) -> 기기 showRewardedAsync -> onestore-ad-callback -> confirmed
//   shop(오늘의 무료) = 기기가 ad-claim으로 confirmed -> claimed 를 받은 뒤 지급. 못 받으면 크론 sweep이 2분 뒤 우편(confirmed -> mailed).
//   revive = 기기가 바로 지급(흐름을 끊지 않음) - 서버는 사후 확인만. 광산은 닫혀 있어(config/mine.json enabled false) 대상 아님.
import CFG from "./onestore_ads.json" with { type: "json" };
import { kstDate } from "./kst.ts";

export const AD_KINDS = ["revive", "shop"] as const;
export type AdKind = typeof AD_KINDS[number];
export const AD_PER_DAY = CFG.perDay as Record<AdKind, number>;
export const CALLBACK_WINDOW_MS = 5 * 60e3; // x-TIMESTAMP ±5분

// 오늘의 무료 아이템(src/core/shop/shop.js freeItemOf와 같은 계산: 1970-01-01부터 KST 날짜 수 % 목록 길이).
export function freeItemOf(today: string) {
  const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse("1970-01-01T00:00:00Z")) / 86400e3);
  return CFG.free.items[days % CFG.free.items.length];
}
// 서버가 알 수 있는 보상(우편 대체 지급용). shop만 - 나머지는 null(기기 지급).
export const adBundleOf = (kind: AdKind, now = Date.now()) =>
  kind === "shop" ? { items: { [freeItemOf(kstDate(now))]: CFG.free.count } } : null;

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
// 길이·내용 비교를 한 번에(문자열 길이가 다르면 false, 같으면 끝까지 다 본다).
function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// 콜백 확인: x-API-KEY == 키, x-TIMESTAMP ±5분(초·밀리초 둘 다 받음),
// x-SIGNATURE == hex(HMAC-SHA256(key = API Key, timestamp + "\n" + 원문 바이트)). rawBody는 받은 바이트 그대로(다시 직렬화하지 않는다).
export async function verifyAdCallback(headers: Headers, rawBody: Uint8Array, apiKey: string, now = Date.now()): Promise<string | null> {
  const key = headers.get("x-api-key") ?? "";
  const ts = headers.get("x-timestamp") ?? "";
  const sig = (headers.get("x-signature") ?? "").toLowerCase();
  if (!apiKey || !sameText(key, apiKey)) return "apiKey";
  const n = Number(ts);
  if (!/^\d+$/.test(ts) || Math.abs((n < 1e12 ? n * 1000 : n) - now) > CALLBACK_WINDOW_MS) return "timestamp";
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(apiKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const msg = new Uint8Array([...new TextEncoder().encode(`${ts}\n`), ...rawBody]);
  return sameText(sig, hex(await crypto.subtle.sign("HMAC", k, msg))) ? null : "signature";
}
