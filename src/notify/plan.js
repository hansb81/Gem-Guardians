// 로컬 알림 예약 목록(docs/notifications.md §3) - 순수 함수. 시각(nowMs)·상태는 호출부(src/notify/notify.js)가 넘긴다.
// 하루 = KST 자정 기준. 앞으로 8일(오늘 포함)치만. 문구는 locales notify.*(호출 시점 언어).
import { KST_OFFSET_MS, kstDate, addDays } from '../core/kst.js';
import { passPending } from '../core/shop/shop.js';
import { t, localized } from '../config/i18n.js';

// 우리 알림 id 범위 - cancelAll이 이 범위만 지운다(다른 알림을 건드리지 않게).
export const NOTIFY_ID_MIN = 7000;
export const NOTIFY_ID_MAX = 7999;
const DAYS = 8;
// 마지막 실행(= 예약하는 지금) 뒤 N1·N2를 보내는 날: 오늘(0)~3일째.
// shortcut: 기획 "1~3일째"를 오늘 포함으로 읽음(오늘 출석·패스를 안 받고 나간 경우도 19·20시에 알림) - 빼려면 1부터.
const RECENT_DAYS = 3;
const RETURN_DAY = 7; // N6 복귀
// 광고성 같은 날 우선순위(앞이 이김). N6는 기획 표에 없어 맨 뒤. N7(일일 상자, docs/missions.md 7장)은 출석(N1) 다음 -
// 출석을 안 받았으면 일일 임무 1번 칸도 남아 있으니 출석 알림 하나로 둘 다 알린다.
const AD_ORDER = ['n4', 'n5', 'n1b', 'n1', 'n7', 'n6'];
const INFO_ORDER = ['n3', 'n2'];

// KST 날짜 + 시:분 -> UTC ms.
export const kstAt = (day, h, m = 0) => Date.parse(day) - KST_OFFSET_MS + (h * 60 + m) * 60e3;
const kstHour = (ms) => new Date(ms + KST_OFFSET_MS).getUTCHours();
const dayHour = (h) => h >= 8 && h <= 20; // 08:00~20:59(21시~8시 광고성 금지, 정보통신망법 §50)

// 연속 보너스 번들 -> "다이아 30, 불사조 깃털 1, 정령석 5"(설정값 그대로 - 문구가 실제 보상과 같아야 한다).
export function bundleText(b) {
  if (!b) return '';
  const parts = [];
  if (b.diamonds) parts.push(`${t('reward.diamonds')} ${b.diamonds}`);
  if (b.gold) parts.push(`${t('reward.gold')} ${b.gold}`);
  for (const [id, n] of Object.entries(b.items ?? {})) if (n) parts.push(`${t(`item.name.${id}`)} ${n}`);
  if (b.spiritStones) parts.push(`${t('notify.stones')} ${b.spiritStones}`);
  return parts.join(', ');
}

// 오늘(KST) 기준 출석 상태 - status가 어제 것(앱을 밤새 켜 둠)일 수도 있다.
// -> { streak: 오늘 전까지 이어진 연속 일수, claimed: 오늘 받음 }
function attToday(att, today) {
  if (!att) return null;
  const n = att.streak ?? 0;
  if (att.today === today) return { streak: att.claimedToday ? Math.max(0, n - 1) : n, claimed: !!att.claimedToday };
  if (att.today === addDays(today, -1) && att.claimedToday) return { streak: n, claimed: false };
  return { streak: 0, claimed: false };
}

/**
 * @param state {{
 *   att?: {today:string, claimedToday:boolean, streak:number, streakGoal:number, streakBonus:object}|null,
 *   passes?: Record<string,{endDay:string|null, claimedDay:string|null}>, graceDays?: number,
 *   events?: {id:string, kind:string, title:any, startsAt?:number|null, endsAt?:number|null, claimed?:boolean, expired?:boolean}[],
 *   comp?: {open:boolean, hasRecord:boolean, seasonEnd:number}|null,
 *   missions?: {day:string, dChest:boolean}|null,  일일 임무(오늘 KST) - 상자를 안 받았으면 오늘 20:00 N7
 *   localHour?: (ms:number) => number,   기기 현지 시(0~23) - 테스트가 해외 시간대를 넣는다
 *   locale?: string,
 * }} state
 * @param nowMs 보정된 지금(서버 시각 기준)
 * @param prefs {{info:boolean, ad:boolean}}
 * @returns {{id:number, kind:string, channel:'rewards'|'events', atMs:number, title:string, body:string, route:string, until?:number}[]}
 */
export function planNotifications(state, nowMs, prefs) {
  const today = kstDate(nowMs);
  const localHour = state.localHour ?? ((ms) => new Date(ms).getHours());
  const loc = state.locale ?? 'ko';
  const out = [];
  for (let k = 0; k < DAYS; k++) {
    const day = addDays(today, k);
    const cands = []; // { kind, channel, atMs, title, body, route }
    const add = (kind, channel, atMs, title, body, route) => atMs > nowMs && cands.push({ kind, channel, atMs, title, body, route });

    if (prefs.info) {
      // N3 패스 마지막 날(endDay + grace) - 실행 여부 상관없이.
      for (const p of Object.values(state.passes ?? {})) {
        if (p?.endDay && addDays(p.endDay, state.graceDays ?? 0) === day && passPending(p, day, state.graceDays ?? 0) > 0) {
          add('n3', 'rewards', kstAt(day, 12), t('notify.n3.title'), t('notify.n3.body'), 'shopPass');
        }
      }
      // N2 패스 보상 쌓임 - 기간 중, 마지막 실행 후 RECENT_DAYS일까지.
      if (k <= RECENT_DAYS) {
        let n = 0;
        for (const p of Object.values(state.passes ?? {})) if (p?.endDay && day <= p.endDay) n = Math.max(n, passPending(p, day, state.graceDays ?? 0));
        if (n > 0) add('n2', 'rewards', kstAt(day, 20), t('notify.n2.title'), t('notify.n2.body', { n }), 'shopPass');
      }
    }

    if (prefs.ad) {
      // N4 이벤트 마감 전날 12:00(받기 가능·안 받음). 마감 시각이 그날 자정이면 마감일은 전날로 본다(endsAt - 1ms).
      for (const e of state.events ?? []) {
        if (e?.kind !== 'claim' || e.claimed || e.expired || e.endsAt == null) continue;
        const at = kstAt(addDays(kstDate(e.endsAt - 1), -1), 12);
        if (kstDate(at) !== day || at >= e.endsAt || (e.startsAt != null && at < e.startsAt)) continue;
        const name = localized(e.title, loc) || (typeof e.title === 'string' ? e.title : '');
        add('n4', 'events', at, t('notify.n4.title', { name }), t('notify.n4.body'), `event:${e.id}`);
      }
      // N5 경쟁 시즌 마감 6시간 전(월 00:00 초기화면 일요일 18:00) - 열려 있고 이번 시즌 기록이 있을 때만.
      const c = state.comp;
      if (c?.open && c.hasRecord && c.seasonEnd && kstDate(c.seasonEnd - 6 * 3600e3) === day) {
        add('n5', 'events', c.seasonEnd - 6 * 3600e3, t('notify.n5.title'), t('notify.n5.body'), 'compRank');
      }
      // N1 / N1b 출석 19:00 - 마지막 실행 후 RECENT_DAYS일까지, 그날 안 받음.
      const a = attToday(state.att, today);
      if (a && k <= RECENT_DAYS && !(k === 0 && a.claimed)) {
        // 그날 전까지의 연속: 오늘 = a.streak, 내일 = 오늘 받았으면 a.streak+1(아니면 끊김), 모레부터 = 끊김.
        const before = k === 0 ? a.streak : k === 1 && a.claimed ? a.streak + 1 : 0;
        const goal = state.att.streakGoal ?? 0;
        if (goal > 0 && before > 0 && (before + 1) % goal === 0 && state.att.streakBonus) {
          add('n1b', 'events', kstAt(day, 19), t('notify.n1b.title', { n: before + 1 }), t('notify.n1b.body', { bonus: bundleText(state.att.streakBonus) }), 'attendance');
        } else add('n1', 'events', kstAt(day, 19), t('notify.n1.title'), t('notify.n1.body'), 'attendance');
      }
      // N7 일일 상자 20:00 - 오늘만, 하루 1번(오늘 상자를 아직 안 받음).
      const ms = state.missions;
      if (k === 0 && ms && ms.day === today && !ms.dChest) add('n7', 'events', kstAt(day, 20), t('notify.n7.title'), t('notify.n7.body'), 'missions');
      // N6 복귀 - 마지막 실행 7일 뒤 12:30, 1번.
      if (k === RETURN_DAY) add('n6', 'events', kstAt(day, 12, 30), t('notify.n6.title'), t('notify.n6.body'), 'menu');
    }

    const pick = (channel, order, slot) => {
      const ok = cands.filter((c) => c.channel === channel && (channel !== 'events' || (dayHour(kstHour(c.atMs)) && dayHour(localHour(c.atMs)))));
      ok.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.atMs - b.atMs);
      const c = ok[0];
      if (!c) return;
      const ad = channel === 'events';
      out.push({
        id: NOTIFY_ID_MIN + k * 10 + slot,
        ...c,
        title: ad ? t('notify.adPrefix') + c.title : c.title,
        body: ad ? c.body + t('notify.optOut') : c.body,
        ...(ad && { until: kstAt(day, 21) }), // 이 시각부터는 늦게 떠도 버린다(안드로이드 AdNightGuard)
      });
    };
    pick('rewards', INFO_ORDER, 0);
    pick('events', AD_ORDER, 1);
  }
  return out.sort((a, b) => a.atMs - b.atMs);
}

// 테스트 버튼(dev): 종류마다 1개씩, 1분 간격으로(fromMs + 1분, +2분, ...). 문구는 진짜와 같게.
export function planTestNotifications(fromMs, bonus) {
  const kinds = [
    ['n1', 'events', 'attendance', t('notify.n1.title'), t('notify.n1.body')],
    ['n1b', 'events', 'attendance', t('notify.n1b.title', { n: 7 }), t('notify.n1b.body', { bonus: bundleText(bonus) })],
    ['n2', 'rewards', 'shopPass', t('notify.n2.title'), t('notify.n2.body', { n: 2 })],
    ['n3', 'rewards', 'shopPass', t('notify.n3.title'), t('notify.n3.body')],
    ['n4', 'events', 'event:test', t('notify.n4.title', { name: 'TEST' }), t('notify.n4.body')],
    ['n5', 'events', 'compRank', t('notify.n5.title'), t('notify.n5.body')],
    ['n6', 'events', 'menu', t('notify.n6.title'), t('notify.n6.body')],
    ['n7', 'events', 'missions', t('notify.n7.title'), t('notify.n7.body')],
  ];
  return kinds.map(([kind, channel, route, title, body], i) => ({
    id: NOTIFY_ID_MAX - i,
    kind,
    channel,
    route,
    atMs: fromMs + (i + 1) * 60e3,
    title: channel === 'events' ? t('notify.adPrefix') + title : title,
    body: channel === 'events' ? body + t('notify.optOut') : body,
  }));
}

