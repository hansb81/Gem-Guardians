// POST /onestore-pns - 원스토어 결제 알림(PNS, docs/onestore-web.md §5-1). 원스토어가 부른다(JWT 없음 - config.toml verify_jwt=false).
// 서명(SHA512withRSA, ONESTORE_WEB_LICENSE_KEY, signature 뺀 JSON 재직렬화)이 맞을 때만 처리. PNS는 늦거나 빠질 수 있어 지급 근거로 쓰지 않는다:
//   COMPLETED -> 서버 API로 다시 조회해 기록·consume/acknowledge(settleWeb). 지급은 기기가 iap-recover로(txId라 중복 없음).
//   CANCELED  -> refunded(hello refunds로 회수).
// 항상 200 - 실패도 server_log만(200이 아니면 원스토어가 3일간 30번 다시 보낸다). 본문 전체는 남기지 않는다(billingKey 등).
import { db } from "../_shared/auth.ts";
import { oneClientId, prodOnly, verifyPnsSignature } from "../_shared/onestore.ts";
import { settleWeb } from "../_shared/onestore_web.ts";

const OK = () => new Response("ok", { status: 200 });

Deno.serve(async (req) => {
  const raw = await req.text().catch(() => "");
  // deno-lint-ignore no-explicit-any
  const log = (level: string, body: any) => db.from("server_log").insert({ source: "onestore-pns", level, body });
  try {
    const key = Deno.env.get("ONESTORE_WEB_LICENSE_KEY");
    if (!key) return (await log("error", { msg: "ONESTORE_WEB_LICENSE_KEY missing" }), OK());
    const signed = await verifyPnsSignature(raw, key);
    // deno-lint-ignore no-explicit-any
    let m: any = null;
    try {
      m = JSON.parse(raw);
    } catch { /* 아래에서 badSignature로 */ }
    const brief = { token: m?.purchaseToken, productId: m?.productId, state: m?.purchaseState, env: m?.environment, msgVersion: m?.msgVersion };
    if (!signed) return (await log("warn", { msg: "badSignature", ...brief }), OK());
    if (m.clientId !== oneClientId("web")) return (await log("warn", { msg: "clientId", ...brief }), OK());
    if (prodOnly("web") && m.environment !== "COMMERCIAL") return (await log("info", { msg: "sandbox skipped", ...brief }), OK());
    let r = "ignored";
    if (m.purchaseState === "COMPLETED") {
      r = await settleWeb(db, { productId: m.productId, purchaseToken: m.purchaseToken, developerPayload: m.developerPayload, _env: m.environment === "SANDBOX" ? "test" : "prod" });
    } else if (m.purchaseState === "CANCELED" && typeof m.purchaseToken === "string") {
      const { data } = await db.rpc("iap_mark_refunded", { p_store: "onestore_web", p_order_ids: [m.purchaseToken] });
      r = `refunded ${data ?? 0}`;
    }
    await log(r === "ok" || r.startsWith("refunded") ? "info" : "warn", { ...brief, r });
  } catch (e) {
    await Promise.resolve(log("error", { msg: String(e) })).catch(() => {}); // 빌더는 then만 있다(catch 없음)
  }
  return OK();
});
