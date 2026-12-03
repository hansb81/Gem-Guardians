// POST /save-put { baseRev, data, deviceId, appVersion, force?, rank?, metrics? } -> { ok, rev } | { ok:false, reason:'conflict', server } |
// tooBig | badData | badRequest (docs/auth.md §3-2). platform은 기기 입력 말고 players.platform. 분당 6회(_shared/ratelimit.ts).
// metrics = 지표 묶음(docs/metrics.md §3) - save 결과와 상관없이, 실패해도 응답은 그대로.
import { handle } from "../_shared/http.ts";
import { savePut } from "../_shared/save.ts";
import { metricsPut } from "../_shared/metrics.ts";
import { appBuildOf } from "../_shared/app_update.ts";

handle("save-put", async ({ uid, body, db }) => {
  const res = await savePut(db, uid, body);
  await metricsPut(db, uid, body.metrics, appBuildOf(body.appBuild));
  return res;
});
