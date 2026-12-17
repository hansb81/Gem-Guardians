// 환생 화면 상태(docs/rebirth.md 9장) - 정비 팝업 입구 버튼, 확인 팝업(길게 누르기), 특성 팝업, 연출.
// 그리기·판정은 src/render/ui/rebirthPopup.js, 계산은 core/rebirth(이미 있는 것만), 실행은 BattleController.rebirth/buyRebirthPerk.
import { PERK_IDS, stonesFor, startFloor, startGold, perkCost, perkEffect } from '../core/rebirth/rebirth.js';
import { t } from '../config/i18n.js';
import { formatNum } from '../render/formatNum.js';
import { HOLD_MS, FX_HALF_MS, hitRebirth } from '../render/ui/rebirthPopup.js';
import { storage } from '../platform/storage.js';

const OFF_KEY = 'rebirthOff'; // 마지막으로 받은 hello.flags.rebirthOff - 이 기기에만(클라우드 세이브 X)

const LOCKED_MSG_MS = 2000; // 잠긴 입구 버튼을 눌렀을 때 안내 시간
const WARM_STEP = 10; // 시작 골드 미리 계산 - 한 번에 10층(모바일에서도 한 조각이 한 프레임 안)
const schedule = (f) => (globalThis.requestIdleCallback ? globalThis.requestIdleCallback(f, { timeout: 200 }) : setTimeout(f, 16));
const dataOf = (c) => ({ balance: c.balance, enemies: c.enemies, obstacles: c.obstacles, floorsData: c.floorsData });

// 특성 효과 값 - atk 배율(×), start 다시 오르는 층, 나머지 +%. 효과 이름(stat)은 팝업이 따로 그린다.
export function perkFxText(cfg, id, lv) {
  const e = perkEffect(cfg, id, lv);
  const v = id === 'atk' ? (e < 1000 ? e.toFixed(2) : formatNum(e)) : id === 'start' ? Math.max(cfg.start.climbMin, cfg.start.climbBase - e) : Math.round((e - 1) * 100);
  return t(`rebirth.perk.${id}.fx`, { v });
}

// 환생석이 처음 늘어나는 가장 가까운 층까지 { d: 몇 층 더, n: 몇 개 더 }. 깊이 보너스가 x2에서 멈추면 2~3층마다 1개라
// "한 층 더 가면 +0" 대신 "3층 더 가면 +1"을 보여 준다. limit 안에 안 늘면 null(공식상 일어나지 않음).
export function nextStoneStep(cfg, runBest, before, limit = 100) {
  const now = stonesFor(cfg, runBest, before);
  for (let d = 1; d <= limit; d++) {
    const n = stonesFor(cfg, runBest + d, before) - now;
    if (n > 0) return { d, n };
  }
  return null;
}

// deps = { getController, playerState, audio, haptics, onDone(result) }.
export function createRebirthUi({ getController, playerState, audio, haptics, onDone }) {
  let warmedTo = 0;
  let warming = false;
  const ui = {
    kind: null, // 'confirm' | 'perks' | null
    fromFloor1: false,
    holdStart: null,
    reason: null,
    fxStart: null, // 연출 시작 시각(ms) | null
    layout: null, // 그릴 때 canvasRenderer.drawRebirth가 채운다
    remoteOff: false, // 서버 원격 끄기(applyRemote) - 화면만 숨긴다, 특성 효과·저장 블록은 playerState 그대로

    // 원격 끄기(docs/rebirth.md 11-3): flags = hello 응답 flags | null(못 닿음). boolean이면 쓰고 기억, 아니면 마지막 값, 없으면 false.
    // 끄기만 - 앱 config가 꺼져 있으면(rebirthOn false) visible()이 계속 false. 진행 중 연출(fxStart)은 끝까지 간다.
    applyRemote(flags) {
      const saved = storage.load(OFF_KEY) === true;
      const off = typeof flags?.rebirthOff === 'boolean' ? flags.rebirthOff : saved;
      if (off !== saved) storage.save(OFF_KEY, off);
      ui.remoteOff = off;
      if (off) ui.close();
    },

    get active() {
      return ui.kind != null || ui.fxStart != null;
    },

    // 입구 버튼: 스위치가 켜져 있고 원격 끄기가 아니면 보인다. 계정 bestFloor < 해금 층이면 잠긴 버튼(locked).
    visible() {
      return playerState.rebirthOn && !ui.remoteOff;
    },
    locked() {
      return playerState.bestFloor < playerState.rebirthConfig.unlockFloor;
    },
    lockedUntil: 0, // 잠긴 버튼을 누른 뒤 "N층에 오픈" 안내를 보일 때까지(performance.now ms)

    // 정비 팝업 view.rebirth - 보이면 시작 골드 미리 계산도 건다(잠겼으면 안 함). lockedMsg = 지금 보일 안내 | null.
    prepView(calm, now = 0) {
      const c = getController();
      if (!c || !ui.visible()) return null;
      if (ui.locked()) {
        const lockedMsg = now < ui.lockedUntil ? t('rebirth.lockedMsg', { n: playerState.rebirthConfig.unlockFloor }) : null;
        return { glow: false, calm, locked: true, lockedMsg };
      }
      warm();
      return { glow: c.rebirthBlock() == null, calm, locked: false, lockedMsg: null };
    },

    open(now = 0) {
      if (!ui.visible()) return;
      if (ui.locked()) {
        audio.play('gem_swap_fail'); // 보관함 잠긴 칸과 같은 소리
        ui.lockedUntil = now + LOCKED_MSG_MS;
        return;
      }
      const block = getController()?.rebirthBlock();
      audio.play('ui_click');
      ui.fromFloor1 = false;
      ui.holdStart = null;
      ui.layout = null;
      if (block == null) {
        ui.kind = 'confirm';
        warm();
        return;
      }
      ui.kind = 'perks';
      ui.reason = reasonText(block);
    },

    close() {
      ui.kind = null;
      ui.holdStart = null;
      ui.reason = null;
      ui.layout = null;
    },

    view() {
      const cfg = playerState.rebirthConfig;
      const rb = playerState.rebirth;
      if (ui.kind === 'perks') {
        return {
          stones: rb.stones, count: rb.count, reason: ui.reason,
          rows: PERK_IDS.map((id) => {
            const lv = rb.perks[id];
            const cost = perkCost(cfg, id, lv);
            return { id, lv, max: cfg.perks[id].maxLv, cost, can: cost != null && rb.stones >= cost, cur: perkFxText(cfg, id, lv), next: cost == null ? null : perkFxText(cfg, id, lv + 1) };
          }),
        };
      }
      const stones = stonesFor(cfg, rb.runBest, rb.runBestBefore);
      const start = ui.fromFloor1 ? 1 : startFloor(cfg, playerState.bestFloor, rb.perks.start);
      const c = getController();
      const ready = Math.min(start - 1, cfg.start.startGoldFloorCap) <= warmedTo;
      return {
        stones,
        more: nextStoneStep(cfg, rb.runBest, rb.runBestBefore) ?? { d: 1, n: 0 },
        toRecord: rb.runBest > rb.runBestBefore ? null : rb.runBestBefore - rb.runBest + 1,
        mul: (1 / cfg.stones.nonRecordMul).toFixed(1),
        start,
        gold: ready && c ? startGold(cfg, dataOf(c), start) : null,
        fromFloor1: ui.fromFloor1,
        hold: ui.holdStart != null ? (performance.now() - ui.holdStart) / HOLD_MS : 0,
      };
    },

    // 팝업·연출 중이면 입력을 먹는다(true).
    pointerDown(x, y) {
      if (ui.fxStart != null) return true;
      if (!ui.kind) return false;
      if (!ui.layout) return true; // 아직 한 번도 안 그림 - 밑의 정비 팝업으로 넘기지 않는다
      const hit = hitRebirth(ui.layout, x, y, PERK_IDS);
      if (!hit) return true;
      if (hit.type === 'ok') ui.holdStart = performance.now();
      else if (hit.type === 'check') {
        audio.play('ui_click');
        ui.fromFloor1 = !ui.fromFloor1;
      } else if (hit.type === 'buy') {
        const r = getController()?.buyRebirthPerk(hit.id);
        audio.play(r?.ok ? 'guardian_upgrade' : 'gem_swap_fail');
      } else {
        audio.play('ui_cancel');
        ui.close();
      }
      return true;
    },

    pointerUp() {
      ui.holdStart = null;
    },

    tick(now) {
      if (ui.holdStart != null && now - ui.holdStart >= HOLD_MS) {
        ui.holdStart = null;
        const r = getController()?.rebirth({ fromFloor1: ui.fromFloor1 }) ?? { ok: false, reason: 'off' };
        if (!r.ok) {
          audio.play('gem_swap_fail');
          ui.kind = 'perks';
          ui.reason = reasonText(r.reason);
          return;
        }
        ui.close();
        ui.fxStart = now;
        audio.play('guardian_tier_up');
        haptics.heavy(); // 설정의 진동 끄기를 따른다(platform/haptics.js)
        onDone(r, now);
      }
      if (ui.fxStart != null && now - ui.fxStart >= FX_HALF_MS * 2) ui.fxStart = null;
    },

    // 뒤로가기: 연출 중엔 무시(삼킴), 팝업은 닫기.
    back() {
      if (ui.fxStart != null) return true;
      if (!ui.kind) return false;
      ui.close();
      return true;
    },
  };

  function reasonText(block) {
    if (block === 'below_unlock') return t('rebirth.block.below_unlock', { n: playerState.rebirthConfig.unlockFloor });
    if (block === 'below_previous_best') return t('rebirth.block.below_previous_best', { n: playerState.rebirth.runBestBefore });
    if (block === 'in_battle') return t('rebirth.block.in_battle');
    return null;
  }

  // 시작 골드 누적 합(core startGold 메모)을 쉬는 시간에 10층씩 채운다 - 첫 계산 0.5초(모바일은 더)가 입력을 막지 않게.
  function warm() {
    const cap = playerState.rebirthConfig.start.startGoldFloorCap;
    if (warming || warmedTo >= cap) return;
    warming = true;
    const step = () => {
      const c = getController();
      if (!c) return void (warming = false);
      const to = Math.min(cap, warmedTo + WARM_STEP);
      startGold(playerState.rebirthConfig, dataOf(c), to + 1);
      warmedTo = to;
      if (to < cap) schedule(step);
      else warming = false;
    };
    schedule(step);
  }

  return ui;
}
