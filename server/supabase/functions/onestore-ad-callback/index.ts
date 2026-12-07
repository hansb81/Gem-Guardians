// POST /onestore-ad-callback - 원스토어 보상형 광고 보상 콜백(docs/onestore-web.md §7). 원스토어가 로그인 없이 부른다
// (config.toml verify_jwt=false) - 헤더 서명으로만 보호: x-API-KEY == ONESTORE_AD_API_KEY, x-TIMESTAMP ±5분,
// x-SIGNATURE = hex(HMAC-SHA256(API Key, timestamp + "\n" + 원문 바이트)). 본문 {requestId, status:"SUCCESS"} -> ad_views confirmed.
// 서명 실패 401, 그 밖(모르는 요청·이미 확인됨·SUCCESS 아님 포함) 200 - 같은 콜백이 다시 와도 한 번만 바뀐다.
// 지급은 여기서 하지 않는다: shop은 기기가 ad-claim으로 받고, 2분 넘게 안 받아 가면 크론(onestoreAds)이 우편으로.
import { db } from "../_shared/auth.ts";
import { verifyAdCallback } from "../_shared/onestore_ads.ts";

const OK = () => new Response("ok", { status: 200 });

Deno.serve(async (req) => {
  // deno-lint-ignore no-explicit-any
  const log = (level: string, body: any) => Promise.resolve(db.from("server_log").insert({ source: "onestore-ad-callback", level, body })).catch(() => {});
  const raw = new Uint8Array(await req.arrayBuffer().catch(() => new ArrayBuffer(0)));
  const bad = await verifyAdCallback(req.headers, raw, Deno.env.get("ONESTORE_AD_API_KEY") ?? "").catch(() => "error");
  if (bad) {
    await log("warn", { msg: "rejected", why: bad });
    return new Response("unauthorized", { status: 401 });
  }
  try {
    // deno-lint-ignore no-explicit-any
    let m: any = null;
    try {
      m = JSON.parse(new TextDecoder().decode(raw));
    } catch { /* 아래에서 badBody */ }
    const requestId = typeof m?.requestId === "string" && m.requestId.length <= 64 ? m.requestId : null;
    if (!requestId || m.status !== "SUCCESS") return (await log("warn", { msg: "badBody", requestId, status: m?.status }), OK());
    const { data } = await db.from("ad_views").update({ status: "confirmed", confirmed_at: new Date().toISOString() })
      .eq("request_id", requestId).eq("status", "pending").select("kind");
    const changed = (data ?? []).length;
    await log("info", { requestId, kind: data?.[0]?.kind ?? null, r: changed ? "confirmed" : "noChange" });
  } catch (e) {
    await log("error", { msg: String(e) });
  }
  return OK();
});
