// src/game/puzzleBattleBridge.js와 같은 역할(퍼즐 clearing 칸 -> 탑 사격)이지만 두 가지가
// 다르다: (1) 렌더가 없으므로 투사체 비행을 기다리지 않고 applyGemClear 직후 바로
// resolveTowerAttack을 불러 피해를 즉시 확정한다(docs/simulation.md "애니메이션 대기는
// secondsPerMove에 포함된 것으로 본다"). (2) T2 모디파이어의 trigger:'special'을 판정하려면
// "이 칸이 특수 잼 발동 범위에 들어서 지워졌는지"가 필요한데, GameState의 clearing cellState는
// 그 정보를 들고 있지 않다(cause는 armed 단계에만 있다가 commit 시 사라짐) - 그래서
// specialActivate/comboActivate 이펙트의 affected 칸 목록을 별도 Set에 태깅해두고, 그 칸이
// 실제로 clearing으로 바뀌는 순간(수백ms~2초 뒤, maxDetonationMs 한도 내) 소비한다.
import { GEM_TYPES } from '../../src/config/gems.js';
import { PuzzleBattleBridge } from '../../src/game/puzzleBattleBridge.js';

const keyOf = (row, col) => `${row},${col}`;

export class SimBridge {
  // onShot(event): 측정 전용(floorSim shotFlight) - 주면 즉시 명중 대신 그 함수에 탄을 넘긴다(비행 시간 근사).
  constructor(battleState, onShot = null) {
    this.battleState = battleState;
    this.onShot = onShot;
    // 특수 잼 발동 -> 전투 기술(docs/skills.md 2장)은 게임 브리지의 판정을 그대로 쓴다(어떤 잼이
    // 기술을 쏘는지 - 변환 잼 제외, 조합 규칙 - 를 여기서 다시 짜지 않기 위해).
    this._caster = new PuzzleBattleBridge(battleState);
    this._prevClearingKeys = new Set();
    this._specialTagged = new Set();
    this._rainbowTagged = new Set(); // 무지개 효과가 지울 칸 - 게임 브리지와 같이 잼 1개 = 1발.
    this.stats = {
      colorCounts: Object.fromEntries(GEM_TYPES.map((g) => [g.id, 0])),
      specialsCreated: 0,
      specialsByKind: {}, // T11 업적: 종류별(시작 부스터로 놓은 잼 제외 - 게임 src/game/missions.js와 같음)
      combosByKind: {}, // T11 업적: 조합 종류별
      maxCascadeIndex: 0,
      cascadeSamples: [], // 스왑마다 "이 Resolution이 도달한 최대 cascadeIndex" 기록(평균 연쇄용).
      bombsDefused: 0,
      bombsExpired: 0,
      totalCellsCleared: 0,
      swapGroupCount: 0, // 색상 그룹 수(스왑당 평균 발사 수 추정용).
      // 무지개 몫 사격(v13-1 rainbowdef 계측): shots = 무지개 잼이 든 발 수, damage = 그 발 피해 중 무지개 몫
      // (sum 모드는 같은 색 일반 잼과 합쳐 1발이라 잼 수 비율로 나눈다), shotDamage = 그 발들의 피해 합(방어 후, 오버킬 포함).
      rainbowShots: 0,
      rainbowGems: 0, // 무지개가 지운 잼 수(모드 간 잼 1개당 피해 비교용)
      rainbowDamage: 0,
      rainbowShotDamage: 0,
    };
    this._resolutionPeakCascade = new Map();
  }

  setTarget(battleState) {
    this.battleState = battleState;
    this._caster.setTarget(battleState);
  }

  update(gameState) {
    const { board, resolutions, effects } = gameState;
    const { cellStates, cols } = board;

    for (const effect of effects) {
      if (effect.elapsedMs !== 0) continue;
      if (effect.type === 'obstacleExpire') {
        this.battleState.applyObstacleWallDamage(effect.wallDamagePct);
        this.stats.bombsExpired++;
      } else if (effect.type === 'specialCreate') {
        this.stats.specialsCreated++;
        if (!effect.placed) this.stats.specialsByKind[effect.kind] = (this.stats.specialsByKind[effect.kind] ?? 0) + 1;
      } else if (effect.type === 'specialActivate' || effect.type === 'comboActivate') {
        if (effect.type === 'comboActivate') this.stats.combosByKind[effect.comboKind] = (this.stats.combosByKind[effect.comboKind] ?? 0) + 1;
        for (const cell of effect.affected) this._specialTagged.add(keyOf(cell.row, cell.col));
        if (effect.type === 'specialActivate' && effect.kind === 'color') {
          for (const cell of effect.affected) this._rainbowTagged.add(cell.row * cols + cell.col);
        }
        if (effect.type === 'specialActivate') this._caster._castSpecialActivate(effect);
        else this._caster._castCombo(effect);
      } else if (effect.type === 'obstacleDestroyed' && effect.id === 'timeBomb' && effect.cause === 'gemCleared') {
        this.stats.bombsDefused++;
      }
    }

    const currentKeys = new Set();
    const groups = new Map(); // resolutionId -> { cascadeIndex, colors: Map<colorIndex, {count, special}> }

    for (let i = 0; i < cellStates.length; i++) {
      const cs = cellStates[i];
      if (!cs || cs.phase !== 'clearing') continue;
      currentKeys.add(i);
      if (this._prevClearingKeys.has(i)) continue;

      const row = Math.floor(i / cols);
      const col = i % cols;
      const key = keyOf(row, col);
      const isSpecial = this._specialTagged.has(key);
      this._specialTagged.delete(key);
      const rainbow = this._rainbowTagged.delete(i);

      const value = cs.value;
      if (value < 0) continue; // EMPTY/COLORLESS - 색이 없다.

      const resolution = resolutions.find(
        (r) => r.phase === 'clearing' && r.watchCells.some((cell) => cell.row === row && cell.col === col)
      );
      if (!resolution) continue;

      const prevPeak = this._resolutionPeakCascade.get(resolution.id) ?? 0;
      this._resolutionPeakCascade.set(resolution.id, Math.max(prevPeak, resolution.cascadeIndex));

      let group = groups.get(resolution.id);
      if (!group) {
        group = { cascadeIndex: resolution.cascadeIndex, colors: new Map() };
        groups.set(resolution.id, group);
      }
      // 음수 = 무지개 몫(같은 색 일반 몫과 따로 쏜다). rainbowDef 'sum'(v12-10 재현)은 예전처럼 같은 색과 합친다.
      const colorKey = rainbow && this.battleState.battleConfig.rainbowDef !== 'sum' ? -1 - value : value;
      let entry = group.colors.get(colorKey);
      if (!entry) {
        entry = { count: 0, special: false, rainbow: 0 };
        group.colors.set(colorKey, entry);
      }
      entry.count += 1;
      if (rainbow) entry.rainbow += 1;
      entry.special = entry.special || isSpecial;
    }

    this._prevClearingKeys = currentKeys;
    for (const i of this._rainbowTagged) if (!cellStates[i]) this._rainbowTagged.delete(i); // 지워지지 않은 표시는 버린다.

    // gameState.update()는 done인 Resolution을 그 틱이 끝나기 전에 이미 resolutions 배열에서
    // 빼버린다 - 그래서 "done 플래그"가 아니라 "이번 틱엔 더 이상 보이지 않는 id"로 완료를
    // 감지한다(평균 연쇄 깊이 샘플용).
    const activeIds = new Set(resolutions.map((r) => r.id));
    for (const [id, peak] of this._resolutionPeakCascade) {
      if (!activeIds.has(id)) {
        this.stats.cascadeSamples.push(peak);
        this._resolutionPeakCascade.delete(id);
      }
    }

    for (const { cascadeIndex, colors } of groups.values()) {
      this.stats.maxCascadeIndex = Math.max(this.stats.maxCascadeIndex, cascadeIndex);
      for (const [colorKey, { count, special, rainbow: rainbowGems }] of colors) {
        const rainbow = colorKey < 0;
        const colorId = GEM_TYPES[rainbow ? -1 - colorKey : colorKey]?.id;
        if (!colorId) continue;
        this.stats.totalCellsCleared += count;
        this.stats.colorCounts[colorId] = (this.stats.colorCounts[colorId] ?? 0) + count;
        this.stats.swapGroupCount++;
        this.stats.rainbowGems += rainbowGems;
        for (const event of this.battleState.applyGemClear(colorId, count, cascadeIndex, special, null, null, rainbow)) {
          if (rainbowGems > 0) {
            this.stats.rainbowShots++;
            this.stats.rainbowShotDamage += event.damage;
            this.stats.rainbowDamage += (event.damage * rainbowGems) / count;
          }
          if (this.onShot) this.onShot(event);
          else this.battleState.resolveTowerAttack(event);
        }
      }
    }
  }
}
