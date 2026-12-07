// 원스토어 웹 미지급 복구 공용(docs/onestore-web.md §5-1): iap-recover(기기 버튼·already_owned), onestore-pns, 크론 onestoreWeb.
// 원스토어 쪽 구매 한 건(미확인 목록 항목 또는 PNS 본문) -> 주인 찾기 -> iapVerify(조회·기록·consume/acknowledge).
// 지급은 하지 않는다 - 기기가 iap-recover 목록(verified = 아직 기기 지급 전)을 받아 txId로 지급한다(중복 없음).
// deno-lint-ignore no-explicit-any
type Db = any;
import { must } from "./result.ts";
import { isNonConsumable, keyOfStoreProductId } from "./iap.ts";
import { iapVerify } from "./iap_verify.ts";
import { finishOneStoreWeb, payloadPlayer } from "./onestore.ts";

export type WebItem = { productId?: string; purchaseToken?: string; developerPayload?: string; _env?: string };

// developerPayload 플레이어 칸(id 앞 8자) -> 플레이어 id. 정확히 한 명일 때만(uuid라 LIKE 대신 범위).
export async function ownerOf(db: Db, uid8: string): Promise<string | null> {
  if (!/^[0-9a-f]{8}$/.test(uid8)) return null;
  const rows = must(await db.from("players").select("id")
    .gte("id", `${uid8}-0000-0000-0000-000000000000`).lte("id", `${uid8}-ffff-ffff-ffff-ffffffffffff`)
    .is("deleted_at", null).limit(2)) as { id: string }[];
  return rows.length === 1 ? rows[0].id : null;
}

// 결과: ok | unknownProduct | noOwner(주인 모름 - 소비하지 않는다: 3일 뒤 원스토어 자동 취소 = 손님 환불) | iapVerify reason.
// uid = 이미 아는 주인(iap-recover는 요청한 플레이어 - payload가 그 플레이어 것일 때만 부른다).
export async function settleWeb(db: Db, item: WebItem, uid?: string): Promise<string> {
  const key = item.productId ? keyOfStoreProductId("onestore_web", item.productId) : null;
  if (!key || typeof item.purchaseToken !== "string") return "unknownProduct";
  const owner = uid ?? await ownerOf(db, payloadPlayer(item.developerPayload));
  if (!owner) return "noOwner";
  const r = await iapVerify({ uid: owner, body: { store: "onestore_web", productKey: key, orderId: item.purchaseToken }, db }) as
    { ok: boolean; reason?: string };
  if (!r.ok) return r.reason ?? "error";
  // 이미 verified였던 주문은 iapVerify가 마켓을 다시 안 부른다 - 목록에 남아 있다 = 아직 소비/확인 전이니 여기서 마무리.
  // (방금 처음 기록돼 iapVerify가 이미 끝냈으면 원스토어가 실패로 답한다 - 무시.)
  if (item._env) await finishOneStoreWeb(item.productId!, item.purchaseToken, isNonConsumable(key), { _env: item._env }).catch(() => false);
  return "ok";
}
