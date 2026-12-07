// POST /ad-request {kind: revive|shop} -> { ok, requestId, left } | limit | badKind - 원스토어 웹 보상형 광고 요청(docs/onestore-web.md §7).
// requestId(추측 불가 UUID)를 ad_views에 pending으로 남기고, 기기는 showRewardedAsync({placementId, requestId})에 싣는다.
// 하루 한도(KST)는 확인된 것(confirmed·claimed·mailed)만 센다 - 못 띄움·중간에 닫음은 한도를 쓰지 않는다.
// 층당 1회·광고 제거 시 무료·경쟁 모드 없음은 기기 규칙 그대로(이 함수는 원스토어가 보상을 확인할 요청을 만들 뿐).
import { fail, handle, must } from "../_shared/http.ts";
import { AD_KINDS, AD_PER_DAY, type AdKind, adBundleOf } from "../_shared/onestore_ads.ts";
import { KST_OFFSET_MS, kstDate } from "../_shared/kst.ts";

handle("ad-request", async ({ uid, body, db }) => {
  const kind = body.kind as AdKind;
  if (!AD_KINDS.includes(kind)) return fail("badKind");
  const now = Date.now();
  const dayStart = new Date(Date.parse(`${kstDate(now)}T00:00:00Z`) - KST_OFFSET_MS).toISOString();
  const { count } = await db.from("ad_views").select("request_id", { count: "exact", head: true })
    .eq("player_id", uid).eq("kind", kind).in("status", ["confirmed", "claimed", "mailed"]).gte("at", dayStart);
  const left = AD_PER_DAY[kind] - (count ?? 0);
  if (left <= 0) return fail("limit");
  const requestId = crypto.randomUUID();
  must(await db.from("ad_views").insert({
    transaction_id: `os:${requestId}`, request_id: requestId, player_id: uid, placement: kind, kind, status: "pending",
    bundle: adBundleOf(kind, now),
  }));
  return { ok: true, requestId, left };
});
