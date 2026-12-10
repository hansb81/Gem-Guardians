// 원스토어 웹 미지급 복구 공용(docs/onestore-web.md §5-1): iap-recover(recoverWeb), onestore-pns, 크론 onestoreWeb.
// 원스토어 쪽 구매 한 건(미확인 목록 항목 또는 PNS 본문) -> 주인 찾기 -> iapVerify(조회·기록·consume/acknowledge).
// 지급은 하지 않는다 - 기기가 iap-recover 목록(verified = 아직 기기 지급 전)을 받아 txId로 지급한다(중복 없음).
// deno-lint-ignore no-explicit-any
type Db = any;
import { must } from "./result.ts";
import { isNonConsumable, keyOfStoreProductId, product } from "./iap.ts";
import { iapVerify } from "./iap_verify.ts";
import { finishOneStoreWeb, oneClientId, onestoreUnconfirmed, payloadPlayer } from "./onestore.ts";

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

const MONTH = 30 * 86400e3;

// iap-recover 본문 {scan?, force?} -> { ok, purchases: [{productKey, orderId}], scanned }.
// purchases = 이 플레이어의 웹 구매 중 기기가 아직 안 받은 것(verified) + 보유 비소모성(재설치·기기 변경 복원). 우편으로 간 것은 granted라 빠진다.
// scan이면 먼저 원스토어 미확인 목록에서 이 플레이어 것을 확인·기록·소비한다. limited() = 분당 scan 한도를 넘었는지(force면 안 묻는다).
export async function recoverWeb(db: Db, uid: string, body: Record<string, unknown>, limited: () => Promise<boolean>) {
  let scanned = 0;
  if (body.scan === true && oneClientId("web") && (body.force === true || !(await limited()))) {
    const { items, errors } = await onestoreUnconfirmed(Date.now() - MONTH + 60e3);
    for (const it of items) {
      if (it.purchaseState !== 0 || payloadPlayer(it.developerPayload) !== uid.slice(0, 8)) continue;
      scanned++;
      const r = await settleWeb(db, it, uid);
      if (r !== "ok") await db.from("server_log").insert({ source: "iap-recover", level: "warn", body: { uid, token: it.purchaseToken, r } });
    }
    if (errors.length) await db.from("server_log").insert({ source: "iap-recover", level: "error", body: { uid, errors } });
  }
  const rows = must(await db.from("purchases").select("product_key, order_id, status")
    .eq("player_id", uid).eq("store", "onestore_web").in("status", ["verified", "granted"])) as
    { product_key: string; order_id: string; status: string }[];
  const purchases = rows.filter((p) => p.status === "verified" || isNonConsumable(p.product_key))
    .map((p) => ({ productKey: p.product_key, orderId: p.order_id }));
  return { ok: true, purchases, scanned };
}

// ---------- 우편 안전장치(20261212000000_onestore_web_recover.sql) ----------
// verified인데 기기가 MAIL_AFTER 넘게 claim하지 않은 결제 -> 우편. 다이아 묶음(dia.*)만: 첫 구매 2배·패스 시작·1회 팩 기록은
// 기기 저장에만 있어 서버가 같게 줄 수 없다 - 그 밖의 상품은 기기 복구(시작·상점 진입·버튼)에 맡긴다.
export const MAIL_AFTER = "30 minutes";
export const mailBundleOf = (key: string) => (key.startsWith("dia.") && !isNonConsumable(key) ? product(key)?.grant ?? null : null);

export async function mailUnclaimedWeb(db: Db, nowMs = Date.now()) {
  const rows = must(await db.from("purchases").select("id, product_key")
    .eq("store", "onestore_web").eq("status", "verified").is("claimed_at", null).is("mailed_at", null).not("player_id", "is", null)
    .lt("verified_at", new Date(nowMs - 30 * 60e3).toISOString()).limit(100)) as { id: number; product_key: string }[];
  let mailed = 0;
  let skipped = 0;
  for (const p of rows) {
    const bundle = mailBundleOf(p.product_key);
    if (!bundle) {
      skipped++;
      continue;
    }
    if (must(await db.rpc("onestore_web_mail_one", { p_id: p.id, p_after: MAIL_AFTER, p_bundle: bundle })) === true) mailed++;
  }
  return { due: rows.length, mailed, skipped };
}
