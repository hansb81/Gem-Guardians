import { playerState } from './playerState.js';
import { storage } from '../platform/storage.js';

// 개발용 패널(?dev=1에서만 생성) - 밸런스를 직접 확인하려고 쓰는 것(docs/balance.md §5).
// 층 이동, 골드 +10000, 탑 레벨 일괄 설정, 2배속. 캔버스가 아니라 평범한 DOM 오버레이로
// 만든다(디버그 전용이라 스타일을 들일 필요가 없다).
// 조합 10종(assets/effects/combos) - [라벨, 왼쪽 잼, 오른쪽 잼]. 왼쪽/오른쪽을 보드에 심고
// 스왑하면 core가 조합 종류를 알아서 판정한다(src/core/specials.js resolveSpecialCombo).
const COMBO_PAIRS = [
  ['라인+라인', 'line', 'line'],
  ['라인+폭탄', 'line', 'bomb'],
  ['폭탄+폭탄', 'bomb', 'bomb'],
  ['컬러+라인', 'color', 'line'],
  ['컬러+폭탄', 'color', 'bomb'],
  ['컬러+컬러', 'color', 'color'],
  ['박스+박스', 'box', 'box'],
  ['박스+라인', 'box', 'line'],
  ['박스+폭탄', 'box', 'bomb'],
  ['박스+컬러', 'box', 'color'],
];

const SKILL_COLORS = ['red', 'blue', 'yellow', 'green', 'purple'];
// [라벨, specialType] - config/skills.json specialGemToSkill 키.
const SKILL_BUTTONS = [
  ['가시', 'line_h'],
  ['용암탄', 'bomb'],
  ['영혼 불꽃', 'box'],
  ['궁극기', 'color'],
  ['대폭발', 'color_color'],
];

// 치트 켜기/끄기(?dev=1에서 오른쪽 위 버튼) - 끄면 패널을 숨기고 H/K 키와 배속을 끈다. 이 기기에만 기억(저장 키 'devCheats').
export const devCheats = { on: true };

export function setupDevPanel(controller, { setTimeScale, getTimeScale, triggerSpecialFx, triggerCombo, triggerShuffle, addSpecial, ranking = null, server = null, cloud = null, mine = null, review = null, update = null, metrics = null, missions = null, guide = null }) {
  const panel = document.createElement('div');
  panel.style.cssText =
    'position:fixed;top:0;left:0;z-index:9999;background:rgba(0,0,0,0.75);color:#fff;' +
    'font:11px monospace;padding:6px;display:flex;gap:6px;align-items:center;flex-wrap:wrap;max-width:100vw;';

  const floorInput = document.createElement('input');
  floorInput.type = 'number';
  floorInput.min = '1';
  floorInput.style.width = '4em';
  floorInput.value = String(controller.floor);
  const floorGo = document.createElement('button');
  floorGo.textContent = '층 이동';
  floorGo.onclick = () => controller.devSetFloor(Number(floorInput.value) || 1);

  const goldBtn = document.createElement('button');
  goldBtn.textContent = '+10000G';
  goldBtn.onclick = () => controller.devAddGold(10000);

  const itemsBtn = document.createElement('button');
  itemsBtn.textContent = '아이템 전부 +5';
  itemsBtn.onclick = () => controller.devAddAllItems(5);

  // 정령(docs/spirits.md) - 화면이 생기기 전 확인용.
  const spiritBtns = [['정령 전부 지급', () => controller.devGrantAllSpirits()], ['정령석 +50', () => controller.devAddSpiritStones(50)], ['정령 전부 레벨 최대', () => controller.devMaxAllSpirits()]].map(([label, fn]) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = fn;
    return b;
  });

  const levelInput = document.createElement('input');
  levelInput.type = 'number';
  levelInput.min = '1';
  levelInput.style.width = '4em';
  levelInput.value = '1';
  const levelGo = document.createElement('button');
  levelGo.textContent = '탑 레벨 일괄';
  levelGo.onclick = () => controller.devSetAllTowerLevels(Number(levelInput.value) || 1);

  const speedLabel = document.createElement('label');
  const speedCheck = document.createElement('input');
  speedCheck.type = 'checkbox';
  speedCheck.checked = getTimeScale() !== 1;
  speedCheck.onchange = () => setTimeScale(speedCheck.checked ? 2 : 1);
  speedLabel.append(speedCheck, '2x');
  const slowLabel = document.createElement('label');
  const slowCheck = document.createElement('input');
  slowCheck.type = 'checkbox';
  slowCheck.onchange = () => setTimeScale(slowCheck.checked ? 0.25 : 1);
  slowLabel.append(slowCheck, '0.25x');

  // 2차 아이템 연출 확인용 - 북 버프(남은 스왑 99), 부활 연출(실패 없이 이벤트+정지만).
  const drumBtn = document.createElement('button');
  drumBtn.textContent = '북 버프 켜기';
  drumBtn.onclick = () => {
    const items = controller.items;
    const cfg = controller.itemsConfig?.items.drum;
    if (!items || !cfg) return;
    items.buff = { id: 'drum', swapsLeft: 99, lastSwapCount: items.gameState?.validSwapCount ?? 0 };
    controller.battleState.setAtkBuff(cfg.mul);
  };
  const reviveBtn = document.createElement('button');
  reviveBtn.textContent = '부활 연출 재생';
  reviveBtn.onclick = () => {
    const bs = controller.battleState;
    const cfg = controller.itemsConfig?.items.revive;
    if (!cfg) return;
    const status = bs.status;
    bs.status = 'failed'; // 실제 revive를 그대로 태운다(HP는 pct로 맞춰짐)
    if (!bs.revive(cfg.pct, cfg.knockSec ?? cfg.freezeSec, cfg.bossMul, cfg)) bs.status = status;
  };

  // 인벤토리(docs/inventory.md) - 최근 지급·차감 로그 50건 보기, 저장을 v1 형식으로 되돌린 뒤 새로고침해 마이그레이션 재실행.
  const logPre = document.createElement('pre');
  logPre.style.cssText = 'display:none;width:100%;max-height:40vh;overflow:auto;margin:0;font:10px monospace;';
  const logBtn = document.createElement('button');
  logBtn.textContent = '인벤토리 로그';
  logBtn.onclick = () => {
    const show = logPre.style.display === 'none';
    logPre.style.display = show ? 'block' : 'none';
    if (!show) return;
    const lines = playerState.inventory.data.log.map((e) => `${new Date(e.t * 1000).toLocaleString()} ${e.src}${e.tx ? ` [${e.tx}]` : ''} ${JSON.stringify(e.d)}`);
    logPre.textContent = lines.reverse().join('\n') ||'(비어 있음)';
  };
  const v1Btn = document.createElement('button');
  v1Btn.textContent = '저장 v1로 되돌려 마이그레이션';
  v1Btn.onclick = () => {
    playerState.devRevertSaveToV1();
    location.reload(); // 새로고침 전에 다른 save()가 덮어쓰지 않게 바로.
  };

  // 튜토리얼 초기화 - 다음 1층 진입 때 최초 튜토리얼이 다시 자동으로 뜬다(docs/tutorial.md).
  const tutorialBtn = document.createElement('button');
  tutorialBtn.textContent = '튜토리얼 초기화';
  tutorialBtn.onclick = () => {
    playerState.tutorial = { ...playerState.tutorial, done: false };
    playerState.save();
  };
  const wipeBtn = document.createElement('button');
  wipeBtn.textContent = '전체 데이터 초기화';
  wipeBtn.onclick = async () => {
    playerState.saveBlocked = true; // 지우는 사이 저장이 다시 쓰지 않게
    await storage.removeAll();
    location.reload();
  };
  panel.append(floorInput, floorGo, goldBtn, itemsBtn, ...spiritBtns, levelInput, levelGo, speedLabel, slowLabel, drumBtn, reviveBtn, logBtn, v1Btn, tutorialBtn, wipeBtn);

  // 환생(docs/rebirth.md 11장 3번) - 화면(C) 전 확인용. 스위치 강제 켜기 = ?rebirth=1로 새로고침(이 기기 개발 서버만).
  const rbInfo = document.createElement('span');
  const rbShow = () => {
    const r = playerState.rebirth;
    rbInfo.textContent = playerState.rebirthOn
      ? `환생 ${r.count} 석 ${r.stones} best ${playerState.bestFloor} run ${r.runBest}/${r.runStart} 특성 ${Object.values(r.perks).join('/')}${controller.rebirthBlock() ? ` [${controller.rebirthBlock()}]` : ' [가능]'}`
      : '환생 꺼짐';
  };
  const rbBtn = (label, fn) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => {
      const res = fn();
      if (res !== undefined) console.log('[rebirth]', label, res);
      if (playerState.rebirthOn) playerState.save();
      rbShow();
    };
    return b;
  };
  const rbOn = new URLSearchParams(location.search).get('rebirth') === '1';
  const rbToggle = rbBtn(rbOn ? '환생 스위치 끄기' : '환생 스위치 켜기', () => {
    const q = new URLSearchParams(location.search);
    if (rbOn) q.delete('rebirth');
    else q.set('rebirth', '1');
    location.search = q.toString();
  });
  const rbFloors = [500, 700, 1000, 1500].map((f) =>
    rbBtn(`최고층·run ${f}`, () => {
      if (!playerState.rebirthOn) return;
      playerState.bestFloor = Math.max(playerState.bestFloor, f);
      playerState.rebirth.runBest = f;
      controller.devSetFloor(f);
    }),
  );
  rbShow();
  panel.append(
    rbInfo, rbToggle, ...rbFloors,
    rbBtn('환생석 +100', () => playerState.rebirthOn && void (playerState.rebirth.stones += 100)),
    rbBtn('특성 초기화', () => {
      if (!playerState.rebirthOn) return;
      for (const k of Object.keys(playerState.rebirth.perks)) playerState.rebirth.perks[k] = 0;
      controller.towersData.forEach((t, i) => (t.stats.attack = controller._atk(playerState.towerLevel(i))));
    }),
    rbBtn('환생 횟수 +1', () => playerState.rebirthOn && void playerState.rebirth.count++),
    rbBtn('환생 횟수 0', () => playerState.rebirthOn && void (playerState.rebirth.count = 0)),
    rbBtn('환생 실행', () => controller.rebirth()),
    ...['atk', 'gold', 'start', 'wall', 'spirit'].map((id) => rbBtn(`특성 ${id}+1`, () => controller.buyRebirthPerk(id))),
  );

  // assets/effects 스프라이트 확인용 - 보드 가운데 칸에서 line/bomb/box/color 발동을
  // 하나씩 강제로 재생해본다(core 매치 규칙 없이, CanvasRenderer._spawnSpecialFx만 확인).
  if (triggerSpecialFx) {
    for (const [label, kind] of [['라인 터뜨리기', 'line'], ['폭탄 터뜨리기', 'bomb'], ['박스 터뜨리기', 'box'], ['컬러 터뜨리기', 'color']]) {
      const btn = document.createElement('button');
      btn.textContent = label;
      btn.onclick = () => triggerSpecialFx(kind);
      panel.append(btn);
    }
  }

  // 조합 연출(manifest.combo) 확인용 - 보드 가운데에 두 특수 잼을 심고 실제로 스왑한다.
  if (triggerCombo) {
    for (const [label, kindA, kindB] of COMBO_PAIRS) {
      const btn = document.createElement('button');
      btn.textContent = label;
      btn.onclick = () => triggerCombo(kindA, kindB);
      panel.append(btn);
    }
  }

  // 랜덤 칸(평범한 잼)을 특수 잼으로 바꾼다 - 터뜨리지 않고 보드에 놓기만.
  if (addSpecial) {
    for (const [label, kind] of [['화살 추가', 'line'], ['폭탄 추가', 'bomb'], ['박스 추가', 'box'], ['무지개 추가', 'color']]) {
      const btn = document.createElement('button');
      btn.textContent = label;
      btn.onclick = () => addSpecial(kind);
      panel.append(btn);
    }
  }

  // 셔플 연출(§셔플 애니메이션) 확인용 - 가능한 수가 있어도 강제로 셔플을 한 번 재생한다.
  if (triggerShuffle) {
    const shuffleBtn = document.createElement('button');
    shuffleBtn.textContent = '셔플 테스트';
    shuffleBtn.onclick = () => triggerShuffle();
    panel.append(shuffleBtn);
  }

  // 젬 기술 v3 이펙트(assets/skills) 확인용 - 현재 전투에 기술/색 효과/면역을 직접 건다.
  const colorSelect = document.createElement('select');
  for (const c of SKILL_COLORS) colorSelect.append(new Option(c, c));
  panel.append(colorSelect);
  for (const [label, specialType] of SKILL_BUTTONS) {
    const btn = document.createElement('button');
    btn.textContent = label;
    // count 0 = 기본 사격 없이 기술만(applyGemClear 설명). 무지개는 고른 색을 chosenColor로.
    btn.onclick = () => controller.battleState?.applyGemClear(colorSelect.value, 0, 1, true, specialType, colorSelect.value);
    panel.append(btn);
  }
  const effectsBtn = document.createElement('button');
  effectsBtn.textContent = '색 효과 5종 걸기';
  effectsBtn.onclick = () => {
    const bs = controller.battleState;
    for (const e of bs?.enemies ?? []) {
      if (e.state !== 'alive') continue;
      for (const c of SKILL_COLORS) bs._applyColorEffect(e, c, 10); // dev 전용 - core 내부 함수 직접 호출.
    }
  };
  const immuneBtn = document.createElement('button');
  immuneBtn.textContent = '보스 면역 토글';
  // 살아 있는 적 전부: 면역 = 고른 색, 약점 = 다음 색. 다시 누르면 해제.
  immuneBtn.onclick = () => {
    const alive = (controller.battleState?.enemies ?? []).filter((e) => e.state === 'alive');
    const on = !alive.some((e) => e.immune.length > 0);
    const c = colorSelect.value;
    const weak = SKILL_COLORS[(SKILL_COLORS.indexOf(c) + 1) % SKILL_COLORS.length];
    for (const e of alive) {
      e.immune = on ? [c] : [];
      e.weak = on ? [weak] : [];
    }
  };
  // 성벽 타격 이펙트·소리 확인 - 살아 있는 적을 방어선으로 끌어온다(엘리트 = rank만 바꿈, 결계 = 10초 켜기).
  const wallBtns = [['성벽 타격(일반)', 'normal'], ['성벽 타격(엘리트)', 'elite'], ['성벽 타격(결계)', 'shield']].map(([label, mode]) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => {
      const bs = controller.battleState;
      if (!bs) return;
      if (mode === 'shield') bs.shieldWall(10, controller.itemsConfig?.items.barrier?.blockFlashSec ?? 0);
      for (const e of bs.enemies ?? []) {
        if (e.state !== 'alive') continue;
        e.progress = 1;
        if (mode !== 'shield' && e.rank !== 'boss') e.rank = mode;
      }
    };
    return b;
  });
  panel.append(effectsBtn, immuneBtn, ...wallBtns, logPre);
  if (ranking) appendRankingDev(panel, ranking);
  // 광산(docs/mine.md) - 메뉴 입구가 생기기 전까지 여기서 연다. 치트는 광산 화면에서 바로 반영된다.
  if (mine) {
    for (const [label, fn] of [['광산 열기', mine.open], ['원석 +1000', () => mine.cheat('ore')], ['광산 +1시간', () => mine.cheat('hour')],
      ['광산 하루 초기화', () => mine.cheat('day')], ['광맥 전부 열기', () => mine.cheat('veins')], ['광산 안내 다시', () => mine.cheat('guide')]]) {
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = fn;
      panel.append(b);
    }
  }
  // 가이드(docs/guide.md 1-6) - 실행: 마을 = 마을 파트부터, 전투 = 열린 정비 팝업 위에서 처음부터.
  if (guide) {
    const runs = ['menuTour', 'growth', 'comp', 'rebirth', 'rebirthPerks'].map((id) => [`${id} 실행`, () => guide.run(id)]);
    for (const [label, fn] of [['가이드 초기화', guide.reset], ...runs]) {
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = fn;
      panel.append(b);
    }
    const comp = document.createElement('button');
    const label = (on) => (comp.textContent = `경쟁 열림 흉내 ${on ? '끄기' : '켜기'}`);
    label(guide.compOpen(false)); // 저장된 값(새로고침해도 유지)
    comp.onclick = () => label(guide.compOpen());
    panel.append(comp);
  }
  // 인앱 리뷰(docs/in-app-review.md) - 강제 트리거 = 조건 무시, 다음 메뉴 복귀(메뉴면 바로) 또는 다음 층 때. 결과는 콘솔 [review].
  if (review) {
    for (const [label, fn] of [['리뷰 상태 초기화', review.reset], ['리뷰 강제 트리거', review.force]]) {
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = fn;
      panel.append(b);
    }
  }
  // 업데이트 안내(docs/app-update.md) - level 강제(마켓·하루 제한 무시, 저장 안 함), Play flexible 다운로드 끝 흉내.
  if (update) {
    for (const [label, fn] of [['업데이트 none', () => update.force('none')], ['업데이트 recommend', () => update.force('recommend')],
      ['업데이트 force', () => update.force('force')], ['업데이트 다운로드 완료', update.ready]]) {
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = fn;
      panel.append(b);
    }
  }
  // 게임 서버 켜기/끄기(config/server.json enabled를 이 기기에서만 덮어씀) - 바꾸면 새로고침.
  if (server) {
    const b = document.createElement('button');
    b.textContent = server.label();
    b.onclick = () => server.toggle();
    panel.append(b);
  }
  // 클라우드 저장(docs/auth.md §8 L1 테스트) - 서버가 켜져 있을 때만. 결과는 버튼 글자에 잠깐.
  if (cloud) {
    for (const [label, fn] of [['클라우드 올리기', cloud.upload], ['서버 save로 덮기(받기)', cloud.pull], ['rev 충돌 흉내(새로고침)', cloud.fakeConflict]]) {
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = async () => {
        b.textContent = `${label}: ${(await fn()) ?? '…'}`;
        setTimeout(() => (b.textContent = label), 3000);
      };
      panel.append(b);
    }
  }

  // 지표(docs/metrics.md §3) - 다음에 보낼 묶음 보기(접었다 폈다), 강제 전송(개발이어도 한 번), 오류 일부러 내기.
  if (metrics) {
    const pre = document.createElement('pre');
    pre.style.cssText = 'display:none;max-height:40vh;overflow:auto;margin:0;flex-basis:100%;white-space:pre-wrap;';
    const show = document.createElement('button');
    show.textContent = '지표 묶음 보기';
    show.onclick = () => {
      const on = pre.style.display === 'none';
      pre.style.display = on ? 'block' : 'none';
      if (on) pre.textContent = metrics.show();
    };
    const send = document.createElement('button');
    send.textContent = '지표 강제 전송';
    send.onclick = async () => {
      send.textContent = `지표 강제 전송: ${(await metrics.send()) ?? '…'}`;
      setTimeout(() => (send.textContent = '지표 강제 전송'), 3000);
      if (pre.style.display !== 'none') pre.textContent = metrics.show();
    };
    const crash = document.createElement('button');
    crash.textContent = '오류 내기';
    crash.onclick = () => metrics.crash();
    panel.append(show, send, crash, pre);
  }

  // 임무·업적(docs/missions.md) - 화면(C단계) 전 확인용. 상태 보기, 진행 +10, 날짜 +1일, 주 +1, 업적 전부 달성 표시, 상자·업적 받기.
  if (missions) {
    const pre = document.createElement('pre');
    pre.style.cssText = 'display:none;max-height:40vh;overflow:auto;margin:0;flex-basis:100%;white-space:pre-wrap;';
    const refresh = () => {
      if (pre.style.display !== 'none') pre.textContent = JSON.stringify(missions.dev.state(), null, 1);
    };
    const btn = (label, fn) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = async () => {
        const r = await fn();
        if (r !== undefined) {
          b.textContent = `${label}: ${typeof r === 'object' ? r.reason ?? (r.ok ? 'ok' : '?') : r}`;
          setTimeout(() => (b.textContent = label), 3000);
        }
        refresh();
      };
      panel.append(b);
    };
    btn('임무 보기', () => {
      pre.style.display = pre.style.display === 'none' ? 'block' : 'none';
    });
    btn('임무 진행 +10', () => missions.dev.addAll(10));
    btn('날짜 +1일', () => missions.dev.shiftDays(1));
    btn('주 +1', () => missions.dev.shiftDays(7));
    btn('업적 전부 달성', () => missions.dev.allAch(true));
    btn('임무 골드 받기', () => {
      const m = playerState.missions;
      let n = 0;
      for (const k of ['d', 'w']) m[k].forEach((_, i) => (n += missions.claimMission(k, i).ok ? 1 : 0));
      return n;
    });
    btn('일일 상자', () => missions.claimServer('daily'));
    btn('주간 상자', () => missions.claimServer('weekly'));
    btn('업적 모두 받기', () => missions.claimServer('ach'));
    panel.append(pre);
  }

  document.body.appendChild(panel);

  const cheatBtn = document.createElement('button');
  cheatBtn.style.cssText = 'position:fixed;top:0;right:0;z-index:10000;font:11px monospace;';
  const apply = () => {
    panel.style.display = devCheats.on ? 'flex' : 'none';
    cheatBtn.textContent = devCheats.on ? '치트 ON' : '치트 OFF';
    if (!devCheats.on) {
      setTimeScale(1);
      speedCheck.checked = false;
      slowCheck.checked = false;
    }
  };
  cheatBtn.onclick = () => {
    devCheats.on = !devCheats.on;
    storage.save('devCheats', devCheats.on);
    apply();
  };
  devCheats.on = storage.load('devCheats') !== false; // initStorage 뒤에 불리므로 여기서 읽는다
  apply();
  document.body.appendChild(cheatBtn);
}

// 랭킹(docs/ranking.md) - 가짜 명단 켜기/끄기, 경쟁 탭 상태 1~4, 시각 앞당기기(정산 대기·초기화), 지난 시즌 결과, 닉네임 초기화.
// ranking = RankingUi.dev(). 메뉴에서 원석을 눌러 확인한다.
function appendRankingDev(panel, ranking) {
  const btn = (text, fn) => {
    const b = document.createElement('button');
    b.textContent = text;
    b.onclick = () => fn(b);
    panel.append(b);
    return b;
  };
  const state = document.createElement('select');
  [['0', '경쟁탭 자동'], ['1', '1 평소'], ['2', '2 정산 대기'], ['3', '3 잠김'], ['4', '4 기록 없음']].forEach(([v, l]) => state.append(new Option(l, v)));
  state.onchange = () => ranking.setCompState(state.value);
  panel.append(state);
  btn('시각 +1시간', () => ranking.advance(3600e3));
  btn('정산 대기로', () => ranking.advance('settle'));
  btn('시즌 초기화 5초 전', () => ranking.advance('reset'));
  btn('닉네임 초기화', () => ranking.resetNickname());
}
