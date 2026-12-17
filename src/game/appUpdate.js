// 최소 버전 체크(docs/app-update.md §5). 판정(judgeUpdate·canRecommend)은 순수 함수, 상태·저장·스토어 호출은 appUpdate.
// 화면(팝업·설정 줄)은 mainMenuScreen, 언제 띄울지는 main.js.
import { platform, PLATFORM_ID } from '../platform/index.js';
import { storage } from '../platform/storage.js';
import { GAME_INFO } from '../config/gameInfo.js';
import { kstDay } from './adContinue.js';

export const RECOMMEND_MAX = 3; // 같은 latestBuild에 최대 3번(하루 1번)
export const RECHECK_MS = 6 * 3600e3; // 백그라운드에서 돌아왔을 때 다시 물어볼 간격(§5-1)
const KEY = 'appUpdate'; // { minBuild, rec: { build, day, n } } - 이 기기에만(클라우드 세이브 X)

const num = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null);

// update = hello 응답 update(없음 = 서버에 못 닿음), saved = 마지막으로 받은 minBuild.
// minBuild가 숫자면 그것으로 판정·저장(§9), null이면(서버 표 읽기 실패) 저장값으로 force만 본다. 웹은 recommend를 안 띄운다(§3).
export function judgeUpdate(update, { build, saved = null, platformId = 'web' }) {
  const min = num(update?.minBuild);
  const latest = num(update?.latestBuild);
  let level = 'none';
  if (min != null) level = build < min ? 'force' : latest != null && build < latest ? 'recommend' : 'none';
  else if (saved != null && build < saved) level = 'force';
  if (level === 'recommend' && (platformId === 'web' || platformId === 'itch')) level = 'none';
  const latestVersion = min != null && typeof update.latestVersion === 'string' ? update.latestVersion : null;
  return { level, minBuild: min ?? saved, latestBuild: latest, latestVersion };
}

// rec = 지난 recommend 기록 { build, day(KST), n } | null. latestBuild가 바뀌면 처음부터.
export function canRecommend(rec, latestBuild, now) {
  if (!rec || rec.build !== latestBuild) return true;
  return rec.n < RECOMMEND_MAX && rec.day !== kstDay(now);
}
export const markRecommended = (rec, latestBuild, now) =>
  ({ build: latestBuild, day: kstDay(now), n: (rec?.build === latestBuild ? rec.n : 0) + 1 });

export const appUpdate = {
  state: judgeUpdate(null, { build: GAME_INFO.build }), // { level, minBuild, latestBuild, latestVersion }
  available: false, // recommend이고 스토어가 "받을 수 있음"(Play check) - 팝업·설정 줄·빨간 점
  ready: false, // Play flexible 다운로드 끝 - [다시 시작]
  judgedAt: 0,
  recDue: false, // 이번 판정에서 recommend 팝업을 띄울 차례(main.js가 메뉴 자동 팝업 뒤에 연다)
  saveBuild: 0, // 내려받으려던 클라우드 세이브를 올린 빌드(§5-4) - 이 앱보다 높으면 force(다시 판정해도 유지)
  checking: false, // Play check 응답 대기(인앱 리뷰는 이동안 대기)

  // update = hello 응답 update | null(오프라인). dev = 개발 패널 강제(제한·웹 무시).
  async apply(update, now = Date.now(), dev = false) {
    const saved = storage.load(KEY) ?? {};
    let s = judgeUpdate(update, { build: GAME_INFO.build, saved: num(saved.minBuild), platformId: dev ? 'dev' : PLATFORM_ID });
    if (this.saveBuild > GAME_INFO.build) s = { ...s, level: 'force', minBuild: Math.max(s.minBuild ?? 0, this.saveBuild) };
    if (!dev && num(update?.minBuild) != null && update.minBuild !== saved.minBuild) storage.save(KEY, { ...saved, minBuild: update.minBuild });
    this.state = s;
    this.judgedAt = now;
    this.available = false;
    this.recDue = false;
    if (s.level !== 'recommend') return s;
    this.checking = true;
    try {
      this.available = dev || !!(await platform.update.check()).available;
    } catch {
      this.available = false;
    } finally {
      this.checking = false;
    }
    this.recDue = this.available && (dev || canRecommend(saved.rec, s.latestBuild, now));
    return s;
  },

  // recommend 팝업을 열었다 - 하루 1번·최대 3번 기록.
  markShown(now = Date.now()) {
    this.recDue = false;
    const saved = storage.load(KEY) ?? {};
    storage.save(KEY, { ...saved, rec: markRecommended(saved.rec, this.state.latestBuild, now) });
  },

  // [업데이트]. Play: force = immediate(설치 후 자동 재시작), recommend = flexible(게임하는 동안 받기).
  // false = 이 마켓은 열 곳이 없음(원스토어 상품ID 없음 등) - 호출부가 안내 토스트.
  start() {
    return platform.update.start(this.state.level === 'force' ? 'immediate' : 'flexible');
  },

  // 다른 기기의 새 버전이 올린 세이브를 불러오려 함(src/net/cloudSave.js onNewerSave) - force와 같은 팝업. 저장 안 함:
  // 다음 시작 때 세이브 판정이 다시 본다.
  forceBySave(build) {
    this.saveBuild = Math.max(this.saveBuild, build);
    return this.apply(null);
  },

  // 개발 패널: level 강제(none/recommend/force).
  devForce(level) {
    const b = GAME_INFO.build;
    const update = level === 'force' ? { minBuild: b + 1, latestBuild: b + 1 } : level === 'recommend' ? { minBuild: 0, latestBuild: b + 1 } : { minBuild: 0, latestBuild: 0 };
    return this.apply({ ...update, latestVersion: level === 'none' ? null : '9.9.9' }, Date.now(), true);
  },
};
