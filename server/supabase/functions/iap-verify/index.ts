// POST /iap-verify - 본문은 _shared/iap_verify.ts(테스트가 가짜 db로 부른다).
import { handle } from "../_shared/http.ts";
import { iapVerify } from "../_shared/iap_verify.ts";

handle("iap-verify", (ctx) => iapVerify(ctx, { claim: true })); // 기기 = 지급 직전 claim(원스토어 웹 우편과 중복 방지)
