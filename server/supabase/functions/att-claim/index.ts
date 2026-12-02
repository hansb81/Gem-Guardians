// POST /att-claim -> { ok, day, txId, bundle, streak, streakBonus } | { ok:false, reason:'already', streak }. 판정은 Postgres 함수 한 트랜잭션.
import { handle, must } from "../_shared/http.ts";
import { kstDate } from "../_shared/kst.ts";
import { attBundles } from "../_shared/start.ts";
import { appBuildOf } from "../_shared/app_update.ts";

// 보상표는 요청 기기 빌드가 받을 수 있는 키만(att-status와 같음, docs/app-update.md §4-3·§12).
handle("att-claim", async ({ uid, body, db }) => {
  const t = attBundles(appBuildOf(body.appBuild));
  return must(await db.rpc("att_claim", { p_player: uid, p_today: kstDate(), p_bundles: t.days, p_streak: t.streak }));
});
