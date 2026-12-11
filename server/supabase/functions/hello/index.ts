// POST /hello {platform, appVersion, appBuild?, legacyId, tossKey?, onestorePlayerId?, push?, metrics?} -> players 생성/갱신, 서버 시각·KST 날짜, 받을 것 개수, features,
// update(최소 버전 체크, docs/app-update.md §4-2 - 옛 앱은 모르는 칸이라 무시), flags.rebirthOff(환생 원격 끄기, docs/rebirth.md 11-3),
// 시작 정보(docs/auth.md §1-E 1번): save 메타, att(att-status 응답), mail(mail-list 응답), claims(claims-pending 응답),
// events(event-list 응답, docs/events.md).
// mail은 예전엔 안 받은 우편 개수(숫자)였다 - 옛 앱은 시작 때 mail-list를 따로 불러 목록으로 덮으므로 배지만 잠깐 늦다.
import { handle, must } from "../_shared/http.ts";
import { kstDate } from "../_shared/kst.ts";
import { startInfo } from "../_shared/start.ts";
import { ADFREE_KEYS } from "../_shared/iap.ts";
import { pushOf } from "../_shared/push.ts";
import { appBuildOf, rebirthOffOf, updateOf } from "../_shared/app_update.ts";
import { metricsPut } from "../_shared/metrics.ts";

const PLATFORMS = ["web", "toss", "android", "onestore", "ios", "onestore-web", "desktop"];
// 기본 켜진 기능(배포 없이 끄기: supabase secrets set FEATURES='{"cloudSave":false}').
const FEATURES = { cloudSave: true, events: true };

handle("hello", async ({ uid, user, body, db }) => {
  const row: Record<string, unknown> = { id: uid, last_seen_at: new Date().toISOString() };
  if (PLATFORMS.includes(body.platform as string)) row.platform = body.platform;
  if (typeof body.legacyId === "string" && body.legacyId.length <= 64) row.legacy_id = body.legacyId;
  if (typeof body.appVersion === "string" && body.appVersion.length <= 32) row.app_version = body.appVersion; // 관리자 레벨 지급 버전 경고(docs/admin.md §4-3)
  row.app_build = appBuildOf(body.appBuild); // 없거나 잘못된 값 = 0(1.0.5 이하)
  // 연결된 로그인 수단(docs/auth.md §5-1 4번) - 익명 표시는 빼고.
  row.linked = [...new Set((user.identities ?? []).map((i) => i.provider).filter((p) => p && p !== "anonymous"))];
  // 토스: getAnonymousKey 값은 해시로만 보관(같은 토스 사용자 찾기·문의 대응용, §5).
  if (body.platform === "toss" && typeof body.tossKey === "string" && body.tossKey && body.tossKey.length <= 256) {
    const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body.tossKey));
    row.toss_key_hash = [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  // 알림 동의(docs/notifications.md §5, 선택 필드 - 옛 앱은 없음 = 무시). 값이 바뀌었을 때만 + push_updated_at.
  const push = pushOf(body.push);
  if (push) {
    const cur = must(await db.from("players").select("push_info, push_ad, push_ad_at").eq("id", uid).maybeSingle()) as
      | { push_info: boolean | null; push_ad: boolean | null; push_ad_at: string | null }
      | null;
    const same = cur && cur.push_info === push.push_info && cur.push_ad === push.push_ad &&
      (cur.push_ad_at ? Date.parse(cur.push_ad_at) : null) === (push.push_ad_at ? Date.parse(push.push_ad_at) : null);
    if (!same) Object.assign(row, push, { push_updated_at: new Date().toISOString() });
  }
  must(await db.from("players").upsert(row));
  await metricsPut(db, uid, body.metrics, row.app_build as number, { visit: true }); // 지표(docs/metrics.md §3) + 오늘 접속(옛 앱 포함) - 실패해도 계속
  // 토스 재설치 복구(docs/auth.md §8 T): 새 계정이면 같은 토스 사용자의 옛 계정 기록을 이 계정으로. 실패해도 hello는 계속.
  // 원스토어 웹(docs/onestore-web.md §6): SDK playerId로 연결 + 로컬 데이터를 지우고 새 익명 계정으로 왔으면 옛 계정 기록을 이 계정으로.
  // 위조 위험: playerId는 기기가 보낸 값 그대로(원스토어에 서명된 플레이어 API 없음) - 게임별 가명 ID라 추측이 어려워 v1은 수용.
  const osId = body.platform === "onestore-web" && typeof body.onestorePlayerId === "string" && body.onestorePlayerId.length <= 128
    ? body.onestorePlayerId : "";
  const restore = row.toss_key_hash ? { fn: "toss_restore", args: { p_to: uid, p_hash: row.toss_key_hash }, source: "toss-restore" }
    : osId ? { fn: "onestore_restore", args: { p_to: uid, p_id: osId }, source: "onestore-restore" } : null;
  let restored = false;
  if (restore) {
    try {
      const r = must(await db.rpc(restore.fn, restore.args)) as { ok: boolean; from?: string };
      if (r.ok) {
        restored = true;
        const { error } = await db.auth.admin.deleteUser(r.from!);
        await db.from("server_log").insert({
          source: restore.source, level: error ? "error" : "info",
          body: { from: r.from, to: uid, deleteError: error ? String(error.message ?? error) : null },
        });
      }
    } catch (e) {
      // DB 오류 글에 키 값이 들어갈 수 있다(unique 위반 "Key (onestore_player_id)=(…)") - playerId는 로그에 남기지 않는다.
      const error = osId ? String(e).replaceAll(osId, "<onestorePlayerId>") : String(e);
      await db.from("server_log").insert({ source: restore.source, level: "error", body: { to: uid, error } });
    }
  }
  const start = await startInfo(db, uid, row.app_build as number); // 이 요청의 appBuild(players.app_build는 통계용)
  const update = await updateOf(db, row.platform, row.app_build as number);
  const flags = { rebirthOff: await rebirthOffOf(db, row.platform) }; // undefined면 JSON에서 빠짐 = 앱은 마지막 값
  let features = {};
  try {
    // 배포 없이 기능 끄기: supabase secrets set FEATURES='{"mail":false}'
    features = JSON.parse(Deno.env.get("FEATURES") ?? "{}");
  } catch { /* 잘못된 값이면 무시 */ }
  // 환불 회수(§7-1): 광고 제거만. 환불된 adFree 주문이 있고 살아 있는 adFree 주문이 없을 때.
  // revokeOrders = 기기가 그 주문(iap:{key}:{orderId})으로 받은 경우에만 회수하게 주문 목록도 준다.
  const adfree = must(await db.from("purchases").select("product_key, order_id, status")
    .eq("player_id", uid).in("product_key", ADFREE_KEYS)) ?? [];
  const refunded = adfree.filter((p) => p.status === "refunded");
  const live = adfree.some((p) => p.status === "verified" || p.status === "granted");
  const revokeOrders = live ? [] : refunded.map((p) => ({ productKey: p.product_key, orderId: p.order_id }));
  // 다이아·아이템·패스 회수(§7-1): 환불된 주문을 90일 동안 내려준다 - 한 번만은 기기 save의 reclaim: txId가 지킨다.
  const since = Date.now() - 90 * 86400e3;
  const mine = must(await db.from("purchases").select("product_key, order_id, status, granted_bundle, reclaim_skip, pass_end, refunded_at")
    .eq("player_id", uid)) ?? [];
  // deno-lint-ignore no-explicit-any
  const refundDue = (p: any) => p.status === "refunded" && !p.reclaim_skip && Date.parse(p.refunded_at) > since;
  // pass_end = 패스 해지(관리자 [패스만 종료]): 환불 상태와 상관없이 패스만 끝낸다(해지는 일부 환불이라 마켓이 환불됨으로 안 올릴 수 있다).
  // deno-lint-ignore no-explicit-any
  const refunds = mine.filter((p: any) => p.pass_end || refundDue(p)).map((p: any) => ({
    passOnly: !!p.pass_end,
    productKey: p.product_key, orderId: p.order_id, granted: p.granted_bundle,
    // deno-lint-ignore no-explicit-any
    live: mine.some((o: any) => o.product_key === p.product_key && (o.status === "verified" || o.status === "granted")),
  }));
  const now = Date.now();
  return {
    ok: true, now, today: kstDate(now), pending: start.claims.claims.length, features: { ...FEATURES, ...features },
    revoke: revokeOrders.length ? ["adFree"] : [], revokeOrders, refunds, restored, update, flags, ...start,
  };
});
