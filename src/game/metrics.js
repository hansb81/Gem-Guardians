// 지표 묶음 기기 쪽(docs/metrics.md §3, §2-4). 오늘(KST) 카운터를 기기 저장소('metrics' 키)에 두고 - 클라우드 세이브에 넣지 않음 -
// hello·save-put에 실어 보낸다(api.js call이 take()로 꺼내 싣고, 응답 ok면 done(true)). 서버는 큰 값으로 덮어 다시 보내도 두 번 안 센다.
// 날짜가 바뀌면 어제 묶음을 다음 전송에 한 번 더 싣고(서버는 오늘·어제만 받음) 비운다. 오류는 세션당 같은 해시 1번, 한 번에 5개.
// 순수 함수(rollDay·addFloor·bundleOf·cleanError·errorHash·scrub)는 tests/metrics.test.js.
import { kstDate } from '../core/kst.js';
import { storage } from '../platform/storage.js';

export const STORAGE_KEY = 'metrics';
// 서버 server/supabase/functions/_shared/metrics.ts 검사와 같은 상한 - 넘으면 묶음째 버려지므로 보내기 전에 자른다.
const LIMIT = { sessions: 1000, playSec: 86400, clears: 10000, fails: 10000, ads: 1000, bestFloor: 10000 };
const FLOOR_MAX = 10000, FLOOR_VAL_MAX = 1000, FLOOR_KEYS_MAX = 200;
const ERR_SEND = 5, ERR_QUEUE = 20, MSG_LEN = 300, STACK_LEN = 800;
const SAVE_EVERY_SEC = 10; // playSec은 10초마다 저장(매 프레임 저장 안 함)

export const emptyDay = (day) => ({ day, sessions: 0, playSec: 0, clears: 0, fails: 0, ads: 0, bestFloor: 0, floors: {}, tutorial: null });
const prevDay = (day) => new Date(Date.parse(day) - 86400e3).toISOString().slice(0, 10);
const hasData = (d) => !!d && (d.sessions > 0 || d.playSec > 0 || d.clears > 0 || d.fails > 0 || d.ads > 0 || d.tutorial != null);

// 날짜 넘김: 오늘이 바뀌었으면 옛 오늘(또는 남은 어제)이 '어제'면 yesterday로, 그보다 오래된 것은 버린다(서버가 안 받음).
export function rollDay(s, today) {
  if (s.today?.day === today) return s;
  const y = prevDay(today);
  const keep = (d) => (d?.day === y && hasData(d) ? d : null);
  return { ...s, yesterday: keep(s.today) ?? keep(s.yesterday), today: emptyDay(today) };
}

// 층 결과 합치기(일반 모드만 - 부르는 쪽이 경쟁·연습을 거른다). 층 키는 최대 200개.
export function addFloor(d, floor, cleared) {
  d[cleared ? 'clears' : 'fails']++;
  if (!Number.isInteger(floor) || floor < 1 || floor > FLOOR_MAX) return;
  const k = String(floor);
  if (!d.floors[k]) {
    if (Object.keys(d.floors).length >= FLOOR_KEYS_MAX) return;
    d.floors[k] = [0, 0];
  }
  d.floors[k][cleared ? 0 : 1]++;
}

// 보낼 묶음(서버 상한으로 자름). floors가 비면 null.
export function bundleOf(d, errors = []) {
  const out = { day: d.day };
  for (const k of Object.keys(LIMIT)) out[k] = Math.min(LIMIT[k], Math.max(0, Math.floor(d[k] || 0)));
  const keys = Object.keys(d.floors ?? {});
  out.floors = keys.length ? Object.fromEntries(keys.map((k) => [k, d.floors[k].map((v) => Math.min(FLOOR_VAL_MAX, v))])) : null;
  out.tutorial = d.tutorial ?? null;
  out.errors = errors.map(({ message, stack }) => ({ message, stack }));
  return out;
}

// 개인 정보 지우기: 20자 넘는 영숫자 덩어리(uuid·토큰 - '-'·'_' 포함), 숫자 5자리 이상 -> '#'.
export const scrub = (s) => String(s ?? '').replace(/[A-Za-z0-9_-]{21,}/g, '#').replace(/\d{5,}/g, '#');

// 오류 하나 정리: 스택 첫 줄이 메시지(V8 "TypeError: ...")면 빼서 서버의 '첫 스택 줄'이 첫 호출 위치가 되게. 지운 뒤 자른다.
export function cleanError(message, stack) {
  const msg = scrub(message || 'Error').slice(0, MSG_LEN) || 'Error';
  let lines = String(stack ?? '').split('\n');
  if (lines[0] && message && lines[0].includes(String(message))) lines = lines.slice(1);
  const st = scrub(lines.map((l) => l.trim()).filter(Boolean).join('\n')).slice(0, STACK_LEN);
  return { message: msg, stack: st || null, hash: errorHash(msg, st) };
}

// 메시지 + 첫 스택 줄 해시(FNV-1a 32bit) - 세션 안 중복 거르기용(서버는 따로 md5).
export function errorHash(message, stack) {
  const s = `${message}\n${String(stack ?? '').split('\n')[0]}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16);
}

// deps: now() = 서버 보정 시각(ms), canSend() = 보내도 되는 실행인가, getBestFloor(), store = storage(load/save/flush).
export function createMetrics() {
  let d = null;
  let s = null;
  let frac = 0; // 아직 playSec에 안 넣은 초
  let forceOnce = false;
  const seen = new Set(); // 이번 세션에 받은 오류 해시

  const save = () => d.store.save(STORAGE_KEY, s);
  const cur = () => {
    s = rollDay(s, kstDate(d.now()));
    return s.today;
  };
  const ready = () => s != null;

  const api = {
    init({ now = Date.now, canSend = () => true, getBestFloor = () => 0, store = storage } = {}) {
      d = { now, canSend, getBestFloor, store };
      const saved = store.load(STORAGE_KEY);
      s = { today: saved?.today ?? null, yesterday: saved?.yesterday ?? null, errors: Array.isArray(saved?.errors) ? saved.errors : [] };
      cur();
    },
    session() {
      if (!ready()) return;
      cur().sessions++;
      save();
    },
    // 전투 화면 실제 초(부르는 쪽이 일시정지·백그라운드·연습을 거른다). 10초마다 저장.
    tick(dtSec) {
      if (!ready()) return;
      frac += dtSec;
      if (frac >= SAVE_EVERY_SEC) api.commit();
    },
    // 모아 둔 초를 넣고 저장(백그라운드로 갈 때도).
    commit() {
      if (!ready() || frac < 1) return;
      const n = Math.floor(frac);
      frac -= n;
      cur().playSec += n;
      save();
    },
    floorEnd(floor, cleared) {
      if (!ready()) return;
      addFloor(cur(), floor, cleared);
      save();
    },
    ad() {
      if (!ready()) return;
      cur().ads++;
      save();
    },
    // 'done' | 'skipped' - 처음 한 번만(다시 보기 연습은 부르지 않음).
    tutorial(kind) {
      if (!ready()) return;
      const t = cur();
      if (t.tutorial) return;
      t.tutorial = kind;
      save();
    },
    error(message, stack) {
      if (!ready()) return;
      const e = cleanError(message, stack);
      if (seen.has(e.hash)) return;
      seen.add(e.hash);
      if (s.errors.length >= ERR_QUEUE) return;
      s.errors = [...s.errors, { message: e.message, stack: e.stack }];
      save();
    },
    // api.js call(hello·save-put)이 부른다: { metrics, done(ok) } 또는 null(보낼 것 없음·보내면 안 되는 실행).
    // 어제 묶음이 남아 있으면 그것 먼저(오늘 묶음은 다음 전송부터 - 서버는 큰 값으로 덮으니 늦어도 손실 없음).
    take() {
      if (!ready() || (!d.canSend() && !forceOnce)) return null;
      forceOnce = false;
      api.commit();
      const t = cur();
      t.bestFloor = Math.max(t.bestFloor, Number(d.getBestFloor()) || 0);
      const day = s.yesterday ?? t;
      const errs = s.errors.slice(0, ERR_SEND);
      if (!hasData(day) && !errs.length) return null;
      return {
        metrics: bundleOf(day, errs),
        done(ok) {
          if (!ok) return;
          if (s.yesterday === day) s.yesterday = null;
          s.errors = s.errors.filter((e) => !errs.includes(e));
          save();
        },
      };
    },
    // 개발 패널: 지금 상태와 다음에 보낼 묶음(꺼내지 않음), 다음 한 번은 개발·localhost여도 보내기.
    peek() {
      if (!ready()) return null;
      const t = cur();
      return { next: bundleOf(s.yesterday ?? t, s.errors.slice(0, ERR_SEND)), state: s, unsavedSec: frac };
    },
    forceNext(on = true) {
      forceOnce = on;
    },
  };
  return api;
}

// 앱 전체에서 하나(main.js가 init, ads.js·api.js 연결).
export const metrics = createMetrics();

// window.onerror·unhandledrejection -> metrics.error. 처리 중 오류는 삼킨다(무한 반복 방지).
export function installErrorHandlers(m = metrics, target = globalThis) {
  target.addEventListener?.('error', (e) => {
    try {
      m.error(e.message || e.error?.message, e.error?.stack);
    } catch { /* 무시 */ }
  });
  target.addEventListener?.('unhandledrejection', (e) => {
    try {
      const r = e.reason;
      m.error(r?.message ?? String(r), r?.stack);
    } catch { /* 무시 */ }
  });
}
