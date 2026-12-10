// POST /cron-jobs {job} - pg_cron(public.cron_call)만 부른다. JWT 없음(config.toml verify_jwt=false),
// 헤더 x-cron-secret == CRON_SECRET 확인. 결과는 server_log(source 'cron-<job>')에 한 줄.
//   onestore : 지난 2일 원스토어 환불(voided) 목록 -> purchases refunded          (매시 7분)
//   toss     : 최근 30일 토스 주문을 1초 간격으로 다시 조회 -> REFUNDED면 refunded   (매시, 한 번에 100건)
//   settle   : 끝난 경쟁 시즌 정산 -> season_results                                (일 15:31 UTC)
//   onestoreWeb : 원스토어 웹 미확인 구매(지난 4일, 3일이면 자동 취소) -> 확인·기록·consume/acknowledge(주인 = payload)
//                 + 지난 2일 웹 환불 목록 -> refunded                                (하루 2번, 03:17·15:17 UTC)
//   onestoreAds : 원스토어 웹 광고 보상 중 확인 2분이 지나도 기기가 안 받아 간 것 -> 우편    (5분마다)
//   onestoreWebMail : 원스토어 웹 결제 중 verified인데 30분 넘게 기기가 안 받아 간 다이아 -> 우편 (10분마다)
import { db } from "../_shared/auth.ts";
import { json } from "../_shared/http.ts";
import { verifyToss } from "../_shared/stores.ts";
import { onestoreUnconfirmed, onestoreVoided } from "../_shared/onestore.ts";
import { mailUnclaimedWeb, settleWeb } from "../_shared/onestore_web.ts";
import { RANKING } from "../_shared/ranking.ts";
import FLOOR_GOLD from "../_shared/floor_gold.json" with { type: "json" };

const DAY = 86400e3;
const TOSS_BATCH = 100; // 1초 간격 x 100 = 약 100초 - Edge Function 무료 구간 제한(150초) 안
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function onestore() {
  const { tokens, errors } = await onestoreVoided(Date.now() - 2 * DAY);
  const { data, error } = await db.rpc("iap_mark_refunded", { p_store: "onestore", p_order_ids: tokens });
  if (error) throw new Error(JSON.stringify(error));
  if (errors.length) throw new Error(`${errors.join(" / ")} (voided ${tokens.length}, marked ${data})`);
  return { voided: tokens.length, marked: data };
}

// shortcut: 30일 주문이 하루 2,400건(100건 x 24회)을 넘으면 하루 안에 다 못 돈다 - 그때는 배치·간격을 늘린다.
async function toss() {
  const { data: rows, error } = await db.from("purchases").select("id, order_id, store_product_id")
    .eq("store", "toss").in("status", ["verified", "granted"])
    .gt("purchased_at", new Date(Date.now() - 30 * DAY).toISOString())
    .or(`rechecked_at.is.null,rechecked_at.lt.${new Date(Date.now() - 20 * 3600e3).toISOString()}`)
    .order("rechecked_at", { ascending: true, nullsFirst: true }).limit(TOSS_BATCH);
  if (error) throw new Error(JSON.stringify(error));
  const refunded: string[] = [];
  let failed = 0;
  for (const [i, p] of (rows ?? []).entries()) {
    if (i) await sleep(1000);
    try {
      const r = await verifyToss(p.order_id, p.store_product_id);
      if (r.status === "refunded") refunded.push(p.order_id);
      await db.from("purchases").update({ rechecked_at: new Date().toISOString() }).eq("id", p.id);
    } catch (e) {
      failed++;
      if (String(e).includes("4095")) break; // 요청 한도 초과 - 다음 시간에
    }
  }
  const { data } = refunded.length
    ? await db.rpc("iap_mark_refunded", { p_store: "toss", p_order_ids: refunded })
    : { data: 0 };
  return { checked: rows?.length ?? 0, refunded: data, failed };
}

async function settle() {
  // 보상은 우편으로(p_mail = rewardsEnabled) - 기기는 우편함에서 받는다.
  const { data, error } = await db.rpc("comp_settle_due", { p_tiers: RANKING.tiers, p_floor_gold: FLOOR_GOLD.gold, p_mail: RANKING.rewardsEnabled });
  if (error) throw new Error(JSON.stringify(error));
  return data;
}

// 주인을 못 찾은 것(noOwner)은 소비하지 않는다 - 3일 뒤 원스토어가 자동 취소(손님 환불). 결과는 건수만.
async function onestoreWeb() {
  const { items, errors } = await onestoreUnconfirmed(Date.now() - 4 * DAY);
  const results: Record<string, number> = {};
  for (const it of items) {
    if (it.purchaseState !== 0) continue;
    const r = await settleWeb(db, it).catch((e) => `error ${e}`.slice(0, 80));
    results[r] = (results[r] ?? 0) + 1;
  }
  const voided = await onestoreVoided(Date.now() - 2 * DAY, Date.now(), "web");
  const { data, error } = await db.rpc("iap_mark_refunded", { p_store: "onestore_web", p_order_ids: voided.tokens });
  if (error) throw new Error(JSON.stringify(error));
  const all = [...errors, ...voided.errors];
  if (all.length) throw new Error(`${all.join(" / ")} (${JSON.stringify(results)}, voided ${voided.tokens.length})`);
  return { unconfirmed: items.length, results, voided: voided.tokens.length, marked: data };
}

async function onestoreAds() {
  const { data, error } = await db.rpc("onestore_ad_mail_due");
  if (error) throw new Error(JSON.stringify(error));
  return { mailed: data };
}

const JOBS: Record<string, () => Promise<unknown>> = { onestore, toss, settle, onestoreWeb, onestoreAds, onestoreWebMail: () => mailUnclaimedWeb(db) };

Deno.serve(async (req) => {
  const secret = Deno.env.get("CRON_SECRET");
  if (!secret || req.headers.get("x-cron-secret") !== secret) return new Response("unauthorized", { status: 401 });
  const job = String((await req.json().catch(() => ({})))?.job ?? "");
  if (!JOBS[job]) return json({ ok: false, reason: "badJob" }, 400);
  try {
    const result = await JOBS[job]();
    await db.from("server_log").insert({ source: `cron-${job}`, level: "info", body: result });
    return json({ ok: true, result });
  } catch (e) {
    await db.from("server_log").insert({ source: `cron-${job}`, level: "error", body: { msg: String(e) } });
    return json({ ok: false, reason: "error" }, 500);
  }
});
