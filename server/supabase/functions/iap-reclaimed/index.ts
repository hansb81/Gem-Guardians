// POST /iap-reclaimed {txId, result} -> 환불 회수 결과 기록(기기 inventory.reclaim delta, short = 이미 써서 못 뺀 양).
// 내 환불된(또는 패스 해지한) 주문만. 같은 주문을 다시 회수하면(클라우드 저장 되돌림) 마지막 결과로 덮는다.
import { fail, handle, must } from "../_shared/http.ts";

handle("iap-reclaimed", async ({ uid, body, db }) => {
  const { txId, result } = body;
  const ok = typeof txId === "string" && txId.length <= 300 && result && typeof result === "object" && JSON.stringify(result).length <= 4000;
  if (!ok) return fail("badRequest");
  must(await db.from("purchases").update({ reclaim: result, reclaimed_at: new Date().toISOString() })
    .eq("player_id", uid).eq("tx_id", txId).or("status.eq.refunded,pass_end.eq.true"));
  return { ok: true };
});
