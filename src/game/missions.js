// 일일·주간 임무 + 업적 기기 쪽(docs/missions.md 6-1). 규칙은 src/core/missions/missions.js(순수), 여기는 시각·세이브·이벤트·서버 받기.
// 진행은 core 이벤트를 이 한 곳에서 센다: 퍼즐 effects(specialCreate·comboActivate·연쇄), 전투 events(enemyDie·skillCast),
// BattleController 훅(층 시작·아이템 사용), main.js(석상 강화·경쟁 판·전투 시간). 출석·상점 무료는 grantedTx(att:·free:{오늘})로 판정.
// 튜토리얼 다시 보기(practice)는 세지 않는다. 경쟁 모드는 센다(D-6). 날짜·주 = 서버 보정 시각(net.clockSkew) KST.
import {
  rollMissions, addProgress, markDone, isDone, chestReady, isoWeekOf, achStats, claimableAch, achRows, achChips, noDmgCounts, countCompWeek, claimLocal,
} from '../core/missions/missions.js';
import { kstDate, addDays, KST_OFFSET_MS } from '../core/kst.js';

const DAY_MS = 86400e3;
const PLAY_COMMIT_SEC = 10; // 전투 시간은 10초마다 넣는다(매 프레임 저장 안 함)

// env = { player(playerState), now() 서버 보정 ms, floorGold(), compOpen(), call(name, body), online(), practice(), metrics(n, dChest),
//         local - 서버 없는 빌드(itch·스테이징, serverAvailableInBuild false): 상자·업적을 서버 대신 claimLocal로 기기에서 받는다,
//         compLevel() 경쟁 석상 고정 Lv, onComplete({ kind:'mission', id, week } | { kind:'combo', comboKind }) - 전투 완료 띠(main.js) }
// 서버 없는 빌드의 '이미 받음' = 세이브 기록(상자: 오늘·이번 주 dChest·wChest - 날짜·주가 바뀌면 sync가 내린다, 업적: ach.got).
function localClaimed(m, txId, achGot) {
  if (txId === `msn:d:${m.day}`) return !!m.dChest;
  if (txId === `msn:w:${m.week}`) return !!m.wChest;
  return txId.startsWith('ach:') && achGot.includes(txId.slice(4));
}

export function createMissions() {
  let cfg = null;
  let env = null;
  let devOffset = 0; // 개발 패널 날짜·주 앞당기기(ms)
  let devAllAch = false; // 개발 패널 - 세이브에서 계산하는 업적도 전부 이룬 것으로
  let playFrac = 0;
  const seen = new WeakSet(); // 이미 센 퍼즐 effect·전투 event
  const chained = new Set(); // 3연쇄를 이미 센 resolution id
  let busy = false;
  let rev = 0; // 저장할 때마다 +1 - 팝업 보기(view) 캐시 키
  let viewCache = null;

  const P = () => env.player;
  const today = () => kstDate(env.now() + devOffset);
  const save = () => {
    rev++;
    P().save();
  };

  const api = {
    get config() { return cfg; },
    init(config, e) {
      cfg = config;
      env = e;
      api.sync();
    },
    ready: () => cfg != null,

    // 고르는 순간의 상태(해금·시드).
    ctx() {
      const inv = P().inventory;
      const day = today();
      return {
        day, week: isoWeekOf(day), playerId: P().ranking?.profile?.playerId ?? '',
        compOpen: !!env.compOpen?.(),
        hotbarItem: inv.hotbar().some((id) => id != null && inv.count(id) >= 1),
      };
    },

    // 날짜·주 넘김 + 상태 판정 임무(출석·상점 무료) + 지표. 바뀌었으면 저장.
    sync() {
      if (!cfg) return;
      const m = P().missions;
      const c = api.ctx();
      let changed = rollMissions(m, cfg, c);
      const tx = P().inventory.data.grantedTx;
      if (tx.includes(`att:${c.day}`)) changed = markDone(m, 'att') || changed;
      if (tx.includes(`free:${c.day}`)) changed = markDone(m, 'free') || changed;
      env.metrics?.(m.d.filter((e) => e.claimed).length, m.dChest);
      if (changed) save();
    },

    // ev 진행 +n. 날짜가 바뀌었으면 먼저 새로 고른다.
    add(ev, n = 1) {
      if (!cfg || env.practice?.()) return;
      const m = P().missions;
      const rolled = rollMissions(m, cfg, api.ctx());
      const open = env.onComplete ? [...m.d, ...m.w].filter((e) => e.ev === ev && !e.claimed && e.prog < e.target) : [];
      if (addProgress(m, ev, n) || rolled) save();
      for (const e of open) if (isDone(e)) env.onComplete({ kind: 'mission', id: e.id, ev: e.ev, week: m.w.includes(e) });
    },
    // 누적 업적 카운터(ach.n) +1. key = 'kills' | 'sp.line' | 'combo.box_bomb' ...
    count(key, n = 1) {
      if (env.practice?.()) return;
      const [a, b] = key.split('.');
      const o = P().ach.n;
      if (b) o[a][b] = (o[a][b] ?? 0) + n;
      else o[a] += n;
    },

    // ---------- 이벤트 ----------
    // 매 프레임: 퍼즐 효과. 시작 부스터·무지개 아이템으로 놓은 잼(placed)은 안 센다. 조합은 바로 터지는 것·바꾸는 것 모두 comboActivate.
    watchPuzzle(gs) {
      if (!cfg || env.practice?.()) return;
      for (const e of gs.effects) {
        if (seen.has(e)) continue;
        seen.add(e);
        if (e.type === 'specialCreate' && !e.placed) {
          api.count(`sp.${e.kind}`);
          api.add('special');
        } else if (e.type === 'comboActivate') {
          if (!P().ach.n.combo[e.comboKind]) env.onComplete?.({ kind: 'combo', comboKind: e.comboKind }); // 업적은 첫 조합만 띠
          api.count(`combo.${e.comboKind}`);
          api.add('combo');
        }
      }
      // 한 번에 3연쇄 이상 = resolution 하나당 1번. 업적 "한 번에 연쇄"는 같은 연쇄 수의 최댓값.
      if (!gs.resolutions.length) chained.clear();
      const n = P().ach.n;
      for (const r of gs.resolutions) {
        if (r.cascadeIndex > n.chainBest) n.chainBest = r.cascadeIndex;
        if (r.cascadeIndex >= 3 && !chained.has(r.id)) {
          chained.add(r.id);
          api.add('chain');
        }
      }
    },
    // 매 프레임: 전투 이벤트. 튜토리얼 몬스터는 안 센다.
    watchBattle(bs) {
      if (!cfg || env.practice?.()) return;
      for (const e of bs.events) {
        if (seen.has(e)) continue;
        seen.add(e);
        if (e.type === 'enemyDie' && !e.tutorial) {
          api.count('kills');
          if (e.rank === 'boss') api.count('bossKills');
          else if (e.rank === 'elite') api.count('elites'); // 업적 "엘리트 처치" = 엘리트 적 처치 수(보스 제외). 임무 d_elite는 층 시작으로 따로
          api.add('kill');
        } else if (e.type === 'skillCast') {
          api.count('skills');
          api.add('skill');
        }
      }
    },
    // 전투 화면 실제 초(일시정지·백그라운드·연습 제외 - main.js가 metrics.tick과 같은 조건으로 부른다).
    tick(dtSec) {
      playFrac += dtSec;
      if (playFrac < PLAY_COMMIT_SEC) return;
      const n = Math.floor(playFrac);
      playFrac -= n;
      api.add('playSec', n);
    },
    // 층 전투 시작(BattleController.beginFloor - 연습·경쟁 판은 안 옴). tag = 'normal' | 'elite' | 'boss'.
    floorBegin(tag) {
      if (tag === 'elite' || tag === 'boss') api.add('eliteBattle');
      if (tag === 'boss') api.add('bossEnter');
    },
    // 층 클리어(BattleController.onFloorClear - 연습·경쟁 판은 안 옴). 업적 "무피해 층 클리어" = 성벽 무피해 + 깬 최고 층 - 20 이상.
    floorClear(floor, wallHit) {
      if (noDmgCounts(floor, P().bestFloor - 1, wallHit)) api.count('noDmg');
    },
    // 하단 바 아이템 사용. 임무는 경쟁 판도 세고(D-6), 업적은 경쟁 고정 키트를 안 센다.
    itemUse(comp) {
      api.add('item');
      if (!comp) api.count('items');
    },
    // 경쟁 판 끝(wave = 도달 웨이브). 업적 "시즌 참가" = 판을 끝낸 서로 다른 ISO 주.
    compEnd(wave) {
      const n = P().ach.n;
      n.compWave = Math.max(n.compWave, Math.floor(wave) || 0);
      countCompWeek(n, isoWeekOf(today()));
      api.add('compRun');
    },

    // ---------- 받기 ----------
    // 임무 하나 골드(기기 전용 tx msn:g:{날짜|주}:{칸 1~}). kind = 'd' | 'w'.
    claimMission(kind, slot) {
      const m = P().missions;
      api.sync();
      const e = m[kind][slot];
      if (!isDone(e) || e.claimed) return { ok: false, reason: 'notReady' };
      const mul = (kind === 'd' ? cfg.daily : cfg.weekly).goldFloorMul ?? 1;
      const gold = Math.max(1, Math.round(env.floorGold() * mul));
      const key = kind === 'd' ? m.day : m.week;
      const g = P().inventory.grant({ gold }, { src: 'mission', txId: `msn:g:${key}:${slot + 1}` });
      e.claimed = true; // duplicate(이미 받음)도 받은 것으로
      api.sync();
      save();
      return { ok: true, delta: g.ok ? g.delta : null };
    },
    dChestReady: () => chestReady(P().missions.d, P().missions.dChest),
    wChestReady: () => chestReady(P().missions.w, P().missions.wChest),

    stats() {
      const p = P();
      return achStats({
        bestFloor: p.bestFloor, towerLevels: p.towerLevels, spirits: p.inventory.data.perm.spirits,
        storySeen: p.story?.seen, compBestWave: p.ranking?.comp?.best?.floor,
      }, p.ach);
    },
    // devAllAch = 개발 패널 "업적 전부 달성" - 안 받은 단계 전부(층 업적은 서버가 best_floor로 거절할 수 있다).
    claimableAch: () => {
      if (!cfg) return [];
      if (devAllAch) return cfg.achievements.flatMap((l) => l.steps.map((s) => s.id)).filter((id) => !P().ach.got.includes(id));
      return claimableAch(cfg, P().ach, api.stats());
    },

    // 상자(kind 'daily' | 'weekly')·업적('ach', ids) 받기 = 서버 mission-claim -> granted를 inventory.grant(txId).
    // 결과 { ok, reason?, deltas:[], rejected:[] }. 오프라인 = { ok:false, reason:'offline' }.
    async claimServer(kind, ids = null) {
      if (busy) return { ok: false, reason: 'busy' };
      if (!env.local && !env.online()) return { ok: false, reason: 'offline' };
      api.sync();
      const m = P().missions;
      let key;
      if (kind === 'daily') {
        if (!api.dChestReady()) return { ok: false, reason: 'notReady' };
        key = m.day;
      } else if (kind === 'weekly') {
        if (!api.wChestReady()) return { ok: false, reason: 'notReady' };
        key = m.week;
      } else {
        key = (ids ?? api.claimableAch()).slice(0, 70);
        if (!key.length) return { ok: false, reason: 'notReady' };
      }
      busy = true;
      let res;
      try {
        res = env.local ? claimLocal(cfg, kind, key, { today: today(), bestFloor: api.stats().bestFloor, claimed: (tx) => localClaimed(m, tx, P().ach.got) })
          : await env.call('mission-claim', { kind, key });
      } finally {
        busy = false;
        rev++;
      }
      if (!res?.ok) return { ok: false, reason: res?.reason ?? 'error' };
      const inv = P().inventory;
      const deltas = [];
      const done = [];
      for (const g of res.granted ?? []) {
        const r = inv.grant(g.bundle, { src: kind === 'ach' ? 'ach' : 'mission', txId: g.txId });
        if (r.ok) deltas.push(r.delta);
        if (r.ok || r.reason === 'duplicate') done.push(g.txId);
      }
      if (done.length && !env.local) env.call('claims-granted', { txIds: done });
      // 이미 받음(already)도 받은 것으로 - 응답이 끊겨 못 받은 지급은 claims-pending이 다시 준다.
      const got = new Set([...(res.granted ?? []).map((g) => g.txId.replace(/^ach:/, '').replace(/^msn:[dw]:/, '')),
        ...(res.rejected ?? []).filter((r) => r.reason === 'already').map((r) => r.key)]);
      if (kind === 'daily' && got.has(key)) {
        if (!m.dChest && (res.granted ?? []).length) {
          P().ach.n.dChests += 1;
          addProgress(m, 'dChest');
        }
        m.dChest = true;
      } else if (kind === 'weekly' && got.has(key)) {
        if (!m.wChest && (res.granted ?? []).length) P().ach.n.wChests += 1;
        m.wChest = true;
      }
      else if (kind === 'ach') for (const id of key) if (got.has(id) && !P().ach.got.includes(id)) P().ach.got.push(id);
      api.sync();
      save();
      return { ok: true, deltas, rejected: res.rejected ?? [] };
    },

    // ---------- 팝업(src/render/missionsPopup.js) ----------
    // 메뉴 빨간 점: 받을 상자·업적이 있거나 오늘 아직 안 열어 봄.
    badge() {
      if (!cfg) return false;
      api.sync();
      return P().missions.seen !== today() || api.dChestReady() || api.wChestReady() || api.claimableAch().length > 0;
    },
    markSeen() {
      const m = P().missions;
      if (m.seen === today()) return;
      m.seen = today();
      save();
    },
    // 그릴 값 묶음. 저장·온라인·받는 중·초가 바뀔 때만 새로 만든다(팝업이 떠 있는 동안 매 프레임 불린다).
    view() {
      if (!cfg) return null;
      const now = env.now() + devOffset;
      const online = !!(env.local || env.online()); // 서버 없는 빌드는 기기에서 받으니 '연결 필요' 없음
      const key = `${rev}|${online}|${busy}|${Math.floor(now / 1000)}|${P().gold}`;
      if (viewCache?.key === key) return viewCache.v;
      api.sync();
      const p = P();
      const m = p.missions;
      const day = m.day;
      const toMidnight = Date.parse(addDays(day, 1)) - KST_OFFSET_MS - now;
      const dow = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7; // 월 0
      const toMonday = toMidnight + (6 - dow) * DAY_MS;
      const floorGold = env.floorGold();
      const rowsOf = (list, mul) => list.map((e) => ({ ...e, done: isDone(e), gold: Math.max(1, Math.round(floorGold * (mul ?? 1))) }));
      const chest = (list, got, bundle) => ({ got, bundle, n: list.filter(isDone).length, total: list.length, ready: chestReady(list, got) });
      const compOpen = !!env.compOpen?.();
      const stats = api.stats();
      let rows = achRows(cfg, p.ach, stats, { compOpen });
      if (devAllAch) rows = rows.map((r) => (r.state === 'done' ? r : { ...r, state: 'claim', prog: r.target }));
      const v = {
        online, busy,
        d: { resetMs: toMidnight, chest: chest(m.d, m.dChest, { spiritStones: cfg.daily.chest.spiritStones, items: cfg.daily.chest.itemsByIsoDay[dow] }), rows: rowsOf(m.d, cfg.daily.goldFloorMul) },
        w: { resetMs: toMonday, chest: chest(m.w, m.wChest, cfg.weekly.chest), rows: rowsOf(m.w, cfg.weekly.goldFloorMul) },
        ach: { rows, chips: achChips(cfg, rows, { compOpen }), claimable: api.claimableAch().length, compLv: env.compLevel?.() ?? null },
      };
      viewCache = { key, v };
      return v;
    },

    // ---------- 개발 패널 ----------
    dev: {
      addAll(n = 10) {
        const m = P().missions;
        for (const e of [...m.d, ...m.w]) if (!e.claimed) e.prog = Math.min(e.target, e.prog + n);
        save();
      },
      shiftDays(n) {
        devOffset += n * DAY_MS;
        api.sync();
      },
      allAch(on = true) {
        devAllAch = on;
      },
      state: () => ({ today: today(), missions: P().missions, ach: P().ach, claimable: api.claimableAch(), devOffsetDays: devOffset / DAY_MS }),
    },
  };
  return api;
}

export const missions = createMissions();
