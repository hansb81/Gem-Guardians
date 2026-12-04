// POST /mission-claim {kind:'daily'|'weekly'|'ach', key, appBuild} -> { ok, granted:[{txId, bundle}], rejected:[{key, reason}] }
// | reason 'badRequest' | 'banned' | 'updateRequired' (docs/missions.md 6-2). daily key = KST 오늘 'YYYY-MM-DD', weekly key = '2026-W49',
// ach key = 업적 id 목록(최대 70). 날짜·주·banned·1회 판정은 SQL mission_claim, 보상은 _shared/missions.json(= config/missions.json).
import { fail, handle, must } from "../_shared/http.ts";
import { appBuildOf } from "../_shared/app_update.ts";
import { metricsPut } from "../_shared/metrics.ts";
import MISSIONS from "../_shared/missions.json" with { type: "json" };

handle("mission-claim", async ({ uid, body, db }) => {
  if (typeof body.kind !== "string") return fail("badRequest");
  const build = appBuildOf(body.appBuild);
  // 실린 지표 묶음 먼저(던지지 않음) - 방금 깬 층이 players.best_floor에 들어가야 층 업적이 거절되지 않는다.
  await metricsPut(db, uid, body.metrics, build);
  return must(await db.rpc("mission_claim", {
    p_player: uid, p_kind: body.kind, p_key: body.key ?? null, p_conf: MISSIONS, p_build: build,
  }));
});
