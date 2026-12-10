// POST /iap-recover {scan?, force?} -> { ok, purchases: [{productKey, orderId}], scanned } - 원스토어 웹 미지급 복구(docs/onestore-web.md §5-1).
// 돌려주는 것 = 이 플레이어의 웹 구매 중 기기가 아직 안 받은 것(verified) + 보유 비소모성(재설치·기기 변경 복원).
// 기기는 각각 iap-verify -> inventory.grant(txId `iap:{key}:{orderId}`, 이미 받은 건 duplicate) -> iap-granted.
// scan = 원스토어 서버 API(미확인 목록)에서 이 플레이어 것(payload 앞 8자)을 먼저 확인·기록·소비한다(결제 직후 앱이 꺼져
// iap-verify까지 못 간 것 - 웹 SDK에는 구매 조회 API가 없다). 기기는 시작(hello 뒤)·상점 진입·already_owned에 scan,
// 상점 "아이템이 안 들어왔어요" 버튼은 force. 원스토어 호출을 줄이려고 scan은 플레이어당 분당 1번(force는 제외, 함수 전체는 분당 6번).
import { handle } from "../_shared/http.ts";
import { recoverWeb } from "../_shared/onestore_web.ts";
import { overLimit } from "../_shared/ratelimit.ts";

handle("iap-recover", ({ uid, body, db }) => recoverWeb(db, uid, body, () => overLimit(uid, "iap-recover-scan")));
