// POST /mail-list -> 우편 목록(최근 50, 받은 것도 claimed로 표시). (시작 때는 hello에 같이 온다 - 팝업 새로고침용)
import { handle } from "../_shared/http.ts";
import { mailList } from "../_shared/start.ts";
import { appBuildOf } from "../_shared/app_update.ts";

// appBuild = 요청 기기 빌드(docs/app-update.md §12) - min_build가 더 높은 우편은 뺀다.
handle("mail-list", ({ uid, body, db }) => mailList(db, uid, appBuildOf(body.appBuild)));
