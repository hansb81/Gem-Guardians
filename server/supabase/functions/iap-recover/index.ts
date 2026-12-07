// POST /iap-recover {scan?} -> { ok, purchases: [{productKey, orderId}] } - 원스토어 웹 미지급 복구(docs/onestore-web.md §5-1).
// 돌려주는 것 = 이 플레이어의 웹 구매 중 기기가 아직 안 받은 것(verified) + 보유 비소모성(재설치·기기 변경 복원).
// 기기는 각각 iap-verify -> inventory.grant(txId `iap:{key}:{orderId}`, 이미 받은 건 duplicate) -> iap-granted.
// scan = 상점 "결제했는데 아이템이 안 들어왔어요"·already_owned: 원스토어 미확인 목록에서 이 플레이어 것(payload 앞 8자)을 먼저
// 확인·기록·소비한다(결제 직후 앱이 꺼져 iap-verify까지 못 간 것). 시작·복귀 때는 scan 없이(DB만, 빠르게).
import { handle, must } from "../_shared/http.ts";
import { isNonConsumable } from "../_shared/iap.ts";
import { oneClientId, onestoreUnconfirmed, payloadPlayer } from "../_shared/onestore.ts";
import { settleWeb } from "../_shared/onestore_web.ts";

const MONTH = 30 * 86400e3;

handle("iap-recover", async ({ uid, body, db }) => {
  let scanned = 0;
  if (body.scan === true && oneClientId("web")) {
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
});
