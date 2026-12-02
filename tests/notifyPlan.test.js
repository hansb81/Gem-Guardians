// 로컬 알림 예약 계산(src/notify/plan.js, docs/notifications.md §3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planNotifications, kstAt, NOTIFY_ID_MIN, NOTIFY_ID_MAX, bundleText } from '../src/notify/plan.js';
import { setLocale } from '../src/config/i18n.js';

const att = JSON.parse(readFileSync(new URL('../config/attendance.json', import.meta.url), 'utf8'));
const KST = (h) => (ms) => new Date(ms + 9 * 3600e3).getUTCHours(); // 기기도 한국
const kstHourFn = KST();
const ALL = { info: true, ad: true };
const now = kstAt('2026-12-02', 10); // 수요일 10:00 KST
const base = (over = {}) => ({
  att: { today: '2026-12-02', claimedToday: true, streak: 2, streakGoal: att.streak.goal, streakBonus: att.streak.bonus },
  passes: {},
  graceDays: 3,
  events: [],
  comp: null,
  localHour: kstHourFn,
  ...over,
});
const kinds = (list) => list.map((n) => `${new Date(n.atMs + 9 * 3600e3).toISOString().slice(5, 16)} ${n.kind}`);
const ofKind = (list, k) => list.filter((n) => n.kind === k);

test('id는 7000~7999, 광고성은 (광고)·수신거부 문구', () => {
  setLocale('ko');
  const list = planNotifications(base({ att: { ...base().att, claimedToday: false } }), now, ALL);
  assert.ok(list.length > 0);
  for (const n of list) {
    assert.ok(n.id >= NOTIFY_ID_MIN && n.id <= NOTIFY_ID_MAX);
    if (n.channel === 'events') {
      assert.ok(n.title.startsWith('(광고) '));
      assert.equal(n.until, kstAt(new Date(n.atMs + 9 * 3600e3).toISOString().slice(0, 10), 21), '그날 KST 21시까지만');
      assert.ok(n.body.endsWith(' · 수신거부: 설정 > 알림'));
    }
  }
  assert.equal(new Set(list.map((n) => n.id)).size, list.length);
  setLocale('en');
  const en = planNotifications(base({ att: { ...base().att, claimedToday: false } }), now, ALL);
  assert.ok(en.filter((n) => n.channel === 'events').every((n) => n.title.startsWith('(광고) [Ad] ') && n.body.endsWith(' · Opt out: Settings > Notifications')));
  setLocale('ko');
});

test('동의 꺼짐이면 광고성 0개, 정보성 꺼짐이면 정보성 0개', () => {
  const s = base({ att: { ...base().att, claimedToday: false }, passes: { weekly: { endDay: '2026-12-05', claimedDay: '2026-12-01' } } });
  assert.equal(planNotifications(s, now, { info: true, ad: false }).filter((n) => n.channel === 'events').length, 0);
  assert.equal(planNotifications(s, now, { info: false, ad: true }).filter((n) => n.channel === 'rewards').length, 0);
  assert.deepEqual(planNotifications(s, now, { info: false, ad: false }), []);
});

test('출석: 오늘 받았으면 내일부터 3일째까지 19:00, 그 뒤 7일째 복귀 1번', () => {
  const list = planNotifications(base(), now, ALL);
  assert.deepEqual(kinds(list), ['12-03T19:00 n1', '12-04T19:00 n1', '12-05T19:00 n1', '12-09T12:30 n6']);
});

test('KST 자정 경계: 23:59에 예약하면 오늘 19시는 지났고, 00:00이면 그날이 0일째', () => {
  const late = kstAt('2026-12-02', 23, 59);
  const s = base({ att: { ...base().att, claimedToday: false } });
  assert.deepEqual(kinds(planNotifications(s, late, ALL)).slice(0, 1), ['12-03T19:00 n1']);
  // 자정 지나 00:00 - 출석 상태는 어제(12-02 받음) 것. 오늘(12-03)은 아직 안 받은 것으로 본다.
  const midnight = kstAt('2026-12-03', 0);
  const l2 = planNotifications(base(), midnight, ALL);
  assert.deepEqual(kinds(l2).slice(0, 4), ['12-03T19:00 n1', '12-04T19:00 n1', '12-05T19:00 n1', '12-06T19:00 n1']);
  assert.ok(l2.every((n) => n.atMs > midnight));
});

test('연속 6일 분기: 어제까지 6일 + 오늘 안 받음 = 오늘 N1b, 문구 수치는 설정값', () => {
  const s = base({ att: { ...base().att, claimedToday: false, streak: 6 } });
  const list = planNotifications(s, now, ALL);
  const b = ofKind(list, 'n1b');
  assert.equal(b.length, 1);
  assert.equal(kinds(b)[0], '12-02T19:00 n1b');
  assert.ok(b[0].title.includes('7일째'));
  assert.ok(b[0].body.includes(bundleText(att.streak.bonus)));
  assert.ok(b[0].body.includes(`다이아 ${att.streak.bonus.diamonds}`));
  // 다음 날부터는 끊겨 평범한 N1
  assert.deepEqual(kinds(ofKind(list, 'n1')), ['12-03T19:00 n1', '12-04T19:00 n1', '12-05T19:00 n1']);
});

test('연속 6일 분기: 오늘 6일째를 받았으면 내일 N1b', () => {
  const s = base({ att: { ...base().att, claimedToday: true, streak: 6 } });
  const list = planNotifications(s, now, ALL);
  assert.deepEqual(kinds(ofKind(list, 'n1b')), ['12-03T19:00 n1b']);
  // 13일째 받음 -> 내일 14일 = 또 보너스
  const l2 = planNotifications(base({ att: { ...base().att, claimedToday: true, streak: 13 } }), now, ALL);
  assert.ok(ofKind(l2, 'n1b')[0].title.includes('14일째'));
});

test('7일 침묵: 8일 범위 안에서 마지막 실행 4~6일째는 출석·패스 알림 없음, 7일째 복귀 1번', () => {
  const s = base({ passes: { monthly: { endDay: '2026-12-30', claimedDay: '2026-12-02' } } });
  const list = planNotifications(s, now, ALL);
  for (const d of ['12-06', '12-07', '12-08']) assert.ok(!kinds(list).some((x) => x.startsWith(d)), d);
  assert.equal(ofKind(list, 'n6').length, 1);
  assert.equal(ofKind(list, 'n2').length, 3); // 12-03~05 20:00
});

test('패스: 기간 중 안 받은 날 N2 {n}일치, endDay+3 마지막 날 12:00 N3(실행 여부 무관)', () => {
  // 12-04에 끝나는 주간 패스, 12-01까지 받음. 오늘(12-02) 안 받음.
  const s = base({ att: null, passes: { weekly: { endDay: '2026-12-04', claimedDay: '2026-12-01' } } });
  const list = planNotifications(s, now, { info: true, ad: false });
  assert.deepEqual(kinds(list), ['12-02T20:00 n2', '12-03T20:00 n2', '12-04T20:00 n2', '12-07T12:00 n3']);
  assert.ok(list[0].body.includes('1일치'));
  assert.ok(list[2].body.includes('3일치'));
  assert.equal(list[3].route, 'shopPass');
  // 다 받았으면(claimedDay = endDay) N3 없음
  const done = planNotifications(base({ att: null, passes: { weekly: { endDay: '2026-12-04', claimedDay: '2026-12-04' } } }), now, { info: true, ad: false });
  assert.equal(ofKind(done, 'n3').length, 0);
  // 마지막 날이 7일째 넘어도 실행과 무관하게(오늘 + 6일)
  const far = planNotifications(base({ att: null, passes: { weekly: { endDay: '2026-12-05', claimedDay: '2026-12-02' } } }), now, { info: true, ad: false });
  assert.deepEqual(kinds(ofKind(far, 'n3')), ['12-08T12:00 n3']);
});

test('이벤트: 마감 전날 12:00, 이미 받은·notice·만료는 제외', () => {
  const endsAt = kstAt('2026-12-06', 0) - 1; // 12-05 23:59:59.999 마감
  const ev = (over) => ({ id: 'e1', kind: 'claim', title: { ko: '출시 기념', en: 'Launch' }, startsAt: kstAt('2026-11-28', 0), endsAt, claimed: false, ...over });
  const list = planNotifications(base({ att: null, events: [ev()] }), now, ALL);
  assert.deepEqual(kinds(list).filter((x) => x.endsWith('n4')), ['12-04T12:00 n4']);
  const n4 = ofKind(list, 'n4')[0];
  assert.equal(n4.title, '(광고) 출시 기념 내일 마감');
  assert.equal(n4.route, 'event:e1');
  // 자정 정각 마감(12-06 00:00)도 마감일 = 12-05 -> 전날 12-04
  assert.equal(kinds(ofKind(planNotifications(base({ att: null, events: [ev({ endsAt: kstAt('2026-12-06', 0) })] }), now, ALL), 'n4'))[0], '12-04T12:00 n4');
  for (const over of [{ claimed: true }, { kind: 'notice' }, { expired: true }, { endsAt: null }]) {
    assert.equal(ofKind(planNotifications(base({ att: null, events: [ev(over)] }), now, ALL), 'n4').length, 0, JSON.stringify(over));
  }
});

test('하루 1개 우선순위: N4 > N5 > N1b > N1', () => {
  const sun = '2026-12-06';
  const seasonEnd = kstAt('2026-12-07', 0);
  const ev = { id: 'e1', kind: 'claim', title: { ko: 'E' }, endsAt: kstAt('2026-12-08', 0) - 1, claimed: false }; // 마감 12-07 -> 12-06 12:00
  const s = base({ att: { ...base().att, today: '2026-12-05', claimedToday: false, streak: 6 }, events: [ev], comp: { open: true, hasRecord: true, seasonEnd } });
  const t0 = kstAt('2026-12-05', 22); // 토 22:00(오늘 19시 지남)
  const s2 = { ...s, att: { ...s.att, claimedToday: true } };
  const day = (list) => list.filter((n) => n.channel === 'events' && kinds([n])[0].startsWith(sun.slice(5)));
  assert.deepEqual(day(planNotifications(s2, t0, ALL)).map((n) => n.kind), ['n4']);
  assert.deepEqual(day(planNotifications({ ...s2, events: [] }, t0, ALL)).map((n) => n.kind), ['n5']);
  assert.deepEqual(kinds(day(planNotifications({ ...s2, events: [] }, t0, ALL))), ['12-06T18:00 n5']);
  // 6일째를 오늘(토) 받음 -> 일요일 N1b, N5 없으면 N1b
  assert.deepEqual(day(planNotifications({ ...s2, events: [], comp: null }, t0, ALL)).map((n) => n.kind), ['n1b']);
  // 경쟁 잠김·기록 없음이면 N5 없음
  assert.equal(ofKind(planNotifications({ ...s2, events: [], comp: { open: false, hasRecord: true, seasonEnd } }, t0, ALL), 'n5').length, 0);
  assert.equal(ofKind(planNotifications({ ...s2, events: [], comp: { open: true, hasRecord: false, seasonEnd } }, t0, ALL), 'n5').length, 0);
});

test('21~8시 차단: 기기 현지 시간이 밤이면 광고성 안 보냄(해외), 정보성은 KST만 본다', () => {
  const s = base({ att: { ...base().att, claimedToday: false }, passes: { weekly: { endDay: '2026-12-05', claimedDay: '2026-12-01' } } });
  // 미국 동부(UTC-5): KST 19:00 = 05:00, KST 12:30 = 22:30 -> 광고성 전부 막힘
  const ny = (ms) => new Date(ms - 5 * 3600e3).getUTCHours();
  const list = planNotifications({ ...s, localHour: ny }, now, ALL);
  assert.equal(list.filter((n) => n.channel === 'events').length, 0);
  assert.ok(list.filter((n) => n.channel === 'rewards').length > 0);
  // 유럽(UTC+1): KST 19:00 = 11:00 -> 통과
  const cet = (ms) => new Date(ms + 3600e3).getUTCHours();
  assert.ok(planNotifications({ ...s, localHour: cet }, now, ALL).some((n) => n.channel === 'events'));
  // 경계: 현지 20:59는 통과, 21:00은 막힘(N1 19:00 KST = 현지 h)
  const shift = (h) => (ms) => (KST()(ms) + h + 24) % 24;
  assert.ok(ofKind(planNotifications({ ...s, localHour: shift(1) }, now, ALL), 'n1').length > 0); // 20시
  assert.equal(ofKind(planNotifications({ ...s, localHour: shift(2) }, now, ALL), 'n1').length, 0); // 21시
  assert.equal(ofKind(planNotifications({ ...s, localHour: shift(-12) }, now, ALL), 'n1').length, 0); // 07시
});

test('밤에 막힌 광고성 대신 같은 날 다음 순위가 나간다', () => {
  // N4(12:00 KST)가 현지 밤이고 N1(19:00 KST)은 낮인 시간대: UTC-10(하와이) 12:00 KST = 17:00 전날, 19:00 KST = 00:00 -> 둘 다 막힘.
  // UTC+3: 12:00 KST = 06:00(막힘), 19:00 KST = 13:00(통과)
  const plus3 = (ms) => new Date(ms + 3 * 3600e3).getUTCHours();
  const ev = { id: 'e', kind: 'claim', title: { ko: 'E' }, endsAt: kstAt('2026-12-05', 0) - 1, claimed: false };
  const list = planNotifications(base({ att: { ...base().att, claimedToday: true }, events: [ev], localHour: plus3 }), now, ALL);
  assert.deepEqual(kinds(list.filter((n) => n.channel === 'events')).slice(0, 1), ['12-03T19:00 n1']);
});

test('정보성 하루 1개: 같은 날 N3와 N2가 겹치면 N3', () => {
  const s = base({ att: null, passes: { weekly: { endDay: '2026-11-30', claimedDay: '2026-11-28' }, monthly: { endDay: '2026-12-30', claimedDay: '2026-12-01' } } });
  const list = planNotifications(s, kstAt('2026-12-03', 9), { info: true, ad: false });
  const d = list.filter((n) => kinds([n])[0].startsWith('12-03'));
  assert.deepEqual(d.map((n) => n.kind), ['n3']);
});
