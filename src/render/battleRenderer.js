import { GEM_TYPES } from '../config/gems.js';
import { TOWER_LAYOUT_CONFIG } from '../config/towerLayout.js';
import { FRAME_NATIVE_W, snapPx, drawImageSnapped } from './screenFit.js';
import { HUD_CONFIG } from '../config/hud.js';
import { pickBackgroundSheetName } from '../config/backgroundSheet.js';
import { drawNine, drawDamage, drawFixedImage, drawText, getUi, getUiFont, getUiMeta, snap, uiReady, brightCopy, textWidth } from './uiKit.js';
import { drawSpirit, SPIRIT_SIZE } from './spiritSprite.js';
import { t, tOr } from '../config/i18n.js';
import { getFontString } from '../config/fonts.js';
import { pickSummonFrame } from '../battle/summon.js';
import { ditherPattern, drawItemIconFallback } from './itemBarRenderer.js';
import { SkillFx } from './skillFx.js';
import { drawCastPose, drawCastBack, drawCastFront, drawCutin } from './guardianCast.js';
import { MonsterFx, isBigMonster } from './monsterFx.js';
import { WinterBattle } from './winterBattle.js';
import { createRng } from '../core/rng.js';
import { audio } from '../audio/AudioManager.js';
import { FX_SLOT_STAGGER_MS, fxTier, lookGrade, lookAnimKey, GuardianAttackFx, atkCfg, atkFrame, drawAtkSprite, quantizeAngle, drawGuardianFxBack, drawGuardianFxBehind, drawGuardianFxFront, drawGuardianOutline, outlineMask } from './guardianFx.js';

// tower.color 값('red'|'blue'|'yellow'|'green'|'purple')은 GEM_TYPES의 id와 같은 이름을
// 쓰므로 그대로 색상표로 재사용한다(하드코딩 회피).
const GEM_COLOR_BY_ID = new Map(GEM_TYPES.map((g) => [g.id, g.color]));

// 스프라이트가 없는 적(기사·마법사 등, config/enemies.json 기준)은 색 도형 + 이름 첫 글자로
// 대신한다(docs/balance.md §4). 색은 종류 이름을 결정적으로 해시해서 고른다(Math.random 금지 -
// CLAUDE.md 규칙, hashLane/hashOffset과 같은 패턴).
const ENEMY_FALLBACK_PALETTE = ['#8aa6c1', '#c17f5a', '#7fae6b', '#b07fc1', '#c1a35a'];

// 엘리트/보스 표시(docs/balance.md §4): 엘리트는 스프라이트 1.25배 + 보라 외곽, 보스는
// 붉은 외곽(1px 테두리를 그림자로 대신 그린다 - shadowBlur 없이 또렷하게) + 이미지가
// 작으면(enemySpriteRules.bossScaleIfSmall) 그때만 확대 - 크기는 _rankScale()이 실제
// 프레임 높이를 보고 정한다.
const RANK_OUTLINE = {
  elite: '#a855f7',
  boss: '#ef4444',
};

// 프레임 이미지 + 색 -> (w+2)x(h+2) 1px 윤곽 캔버스. 프레임마다 한 번 굽는다(guardianFx.outlineMask와 같은 윤곽 규칙).
const rankOutlines = new WeakMap();
function rankOutline(img, color) {
  let byColor = rankOutlines.get(img);
  if (!byColor) rankOutlines.set(img, (byColor = new Map()));
  let c = byColor.get(color);
  if (c) return c;
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const src = document.createElement('canvas');
  src.width = w;
  src.height = h;
  const sctx = src.getContext('2d', { willReadFrequently: true });
  sctx.drawImage(img, 0, 0);
  const d = sctx.getImageData(0, 0, w, h).data;
  const alpha = new Uint8Array(w * h);
  for (let i = 0; i < alpha.length; i++) alpha[i] = d[i * 4 + 3];
  const mask = outlineMask(alpha, w, h);
  c = document.createElement('canvas');
  c.width = w + 2;
  c.height = h + 2;
  const cctx = c.getContext('2d');
  const id = cctx.createImageData(w + 2, h + 2);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    id.data[i * 4] = r;
    id.data[i * 4 + 1] = g;
    id.data[i * 4 + 2] = b;
    id.data[i * 4 + 3] = 255;
  }
  cctx.putImageData(id, 0, 0);
  byColor.set(color, c);
  return c;
}

const ENEMY_LANE_COUNT = 3;
const BOSS_LANE_ORDER = [1, 2, 0]; // 가운데, 하단, 상단(줄 0이 맨 위)
// 같은 줄 안에서 적마다 발 y를 위아래로 흩는 범위(원본 px, 그리기 배율을 곱함). boss = 대형 보스 포함(데이터에 따로 구분 없음).
// 줄(lane)과 마찬가지로 렌더 전용 - core·판정·시뮬·리플레이엔 y가 없다. ?jitter=0 / ?jitter=8 로 바꿔 비교(main.js).
export const LANE_JITTER = { enabled: true, normal: 5, elite: 3, boss: 0 };
const byFootY = (a, b) => a.footY - b.footY || a.enemy.id - b.enemy.id;
// 적 id -> [0,1) 고정값. 게임 RNG를 건드리지 않는 별도 해시라 스폰·드롭 순서와 무관하고, 같은 판이면 매번 같다.
function jitter01(id) {
  let h = Math.imul((id >>> 0) ^ 0x1a2e5f3d, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}
// 지속 피해 틱(enemyHit.source) - 밀림 없이 번쩍임만. 화상 같은 새 지속 피해가 생기면 여기에 추가.
const DOT_SOURCES = new Set(['poison']);
// 정령(docs/spirits.md 7장): 수호자 발에서 SPIRIT_FLOAT_PX(원본 px) 위에 띄우고 ±1px 둥실(SPIRIT_BOB_MS 주기, 수호자마다 위상 다르게).
// 발동하면 SPIRIT_FLASH_FRAMES 프레임 동안 한 단계 밝은 색. 추가 사격 투사체는 수호자 것보다 SPIRIT_SHOT_SHRINK만큼 작은 배율.
const SPIRIT_FLOAT_PX = 6;
const SPIRIT_BOB_MS = 800;
const SPIRIT_FLASH_FRAMES = 2;
const SPIRIT_SHOT_SHRINK = 0.5;
const SHIELD_BLINK_FRAMES = 2; // 결계 테두리 색 교대 주기(프레임)
const DAMAGE_FLOAT_PX = 26;

// assets/backgrounds/manifest.json 로딩 실패 시 쓰는 기본값(manifest.json 기준 고정값).
const DEFAULT_BG_FRAME_W = 150;
// 150폭 층 배경 -> 180폭 frame 가로에 꽉(1.2 x s). 180폭 배경이 들어오면 1로.
const BG_FRAME_SCALE = 1.2;
const DEFAULT_BG_FRAME_H = 80;
const DEFAULT_BG_FRAMES = 8;
const DEFAULT_BG_FRAME_MS = 200;
const BG_FALLBACK_FILL = '#0d0a10';
// 몬스터가 나오는 오른쪽 끝 살짝 어둠(체커 디더, 반투명 없음) - 25% 한 단계, 원본 4px(논리 8px).
const EDGE_FOG_STEP = 8;
const EDGE_FOG_TILES = [[0]]; // 4x4 타일의 2x2 칸 번호(0 왼위, 1 오위, 2 왼아래, 3 오아래)
const _fogPatterns = [];
function fogPattern(ctx, level) {
  if (_fogPatterns[level]) return _fogPatterns[level];
  const tile = document.createElement('canvas');
  tile.width = 4;
  tile.height = 4;
  const t = tile.getContext('2d');
  t.fillStyle = BG_FALLBACK_FILL;
  for (const c of EDGE_FOG_TILES[level]) t.fillRect((c % 2) * 2, (c >> 1) * 2, 2, 2);
  return (_fogPatterns[level] = ctx.createPattern(tile, 'repeat'));
}
const DEFAULT_PLINTH_FRAME_W = 23;
const DEFAULT_PLINTH_FRAME_H = 12;
const DEFAULT_PLINTH_FRAMES = 8;
// 받침 위치(assets/backgrounds/manifest.json plinth.anchor) - 석상 이미지(16x20 네이티브)
// 왼쪽 위 기준 오프셋.
const PLINTH_OFFSET_NATIVE = { x: -3, y: 14 };

// assets/towers/manifest.json 로딩 실패 시 쓰는 기본값(README/manifest.json 기준 고정값).
const DEFAULT_TOWER_FRAME_W = 16;
const DEFAULT_TOWER_FRAME_H = 20;
const DEFAULT_TOWER_DRAW_SCALE = 3;
const DEFAULT_TOWER_MUZZLE = { x: 8, y: 5 };
const DEFAULT_ATTACK_FRAMES = 6;
const DEFAULT_ATTACK_FRAME_MS = 80;
const DEFAULT_ATTACK_FIRE_FRAME = 3;
const DEFAULT_IDLE_FRAMES = 4;
const DEFAULT_IDLE_FRAME_MS = 150;
const DEFAULT_PROJECTILE_SPEED = 480;
// 한 탑이 한 번에 여러 발(잼 1개 = 1발)을 쏠 때 발 사이 간격. 20발이어도 1초라 shotTimeoutMs(3초) 안.
const VOLLEY_GAP_MS = 50;
// 연사의 둘째 발부터 위아래로 번갈아 휘어 날아간다(여러 갈래). 값 = 거리 대비 휨, 꼭대기 벗어남은 그 절반.
const VOLLEY_BENDS = [0, 0.2, -0.2, 0.4, -0.4];

// 탑 5개 배치 순서(config/balance.json tower.towers 순서 = red,blue,yellow,green,purple)의 열.
// 왼쪽 열 = 1·3·5번째(3개), 오른쪽 열 = 2·4번째(2개) - 지그재그(assets/towers/README.md).
const TOWER_SLOTS = ['left', 'right', 'left', 'right', 'left'];

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

// 문자열을 lane 인덱스로 안정적으로 매핑한다(배열 순서가 바뀌어도 같은 적 id는 같은 lane).
function hashLane(id, laneCount) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h % laneCount;
}

// 탑 id -> 고정 ms 오프셋(대기 애니메이션 시작 시점을 어긋나게 함). Math.random 금지 -
// 결정적 해시만 사용(docs 규칙, core 밖이라도 동일하게 적용).
function hashOffset(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h % 10000;
}

// 전투 패널(상단 1/3) 내부 - 성벽 + 탑 5개 디펜스 화면을 그린다. battleState를 읽기만 하고
// 바꾸지 않는다. battleState.events는 core의 GameState.effects와 같은 패턴(elapsedMs가
// 늘고 durationMs를 넘으면 battleState가 알아서 치운다)이라 여기서는 매 프레임 그대로
// 읽어 t = elapsedMs/durationMs로 애니메이션만 표현한다(별도 타이머/풀 불필요).
export class BattleRenderer {
  constructor() {
    // 탑 id -> { mode: 'idle'|'attack', attackStartMs, firedProjectile, idleOffsetMs,
    // volley: [{ event, fallbackPos }] }(이번 공격 동작에 쏠 발들). draw()가 매 프레임 갱신한다(렌더 전용 상태,
    // battleState는 발사 "시점"만 이벤트로 알려줄 뿐 애니메이션 진행은 모른다).
    this._towerAnimStates = new Map();
    this._winter = new WinterBattle(); // 겨울 꾸밈 - 기간 밖이면 아무것도 안 받고 안 그린다.
    // towerAttack 이벤트(객체 참조) 단위 처리 여부 - CanvasRenderer._seenEffects와 같은
    // 패턴(WeakSet이라 이벤트가 battleState.events에서 빠지면 자동으로 사라짐).
    this._seenTowerAttacks = new WeakSet();
    // enemyHit 이벤트 -> 데미지 숫자를 띄울 자리(x, 몬스터 머리 위 y). 몬스터가 있는 동안은 따라가고,
    // 죽어서 목록에서 빠진 뒤에도 마지막 자리에서 숫자가 끝까지 떠오른다(이벤트가 사라지면 같이 정리).
    this._hitNumberPos = new WeakMap();
    // 화면에 날아가는 중인 투사체 스프라이트 목록. towerAttack 발사 시점이 아니라 공격
    // 애니메이션의 fireFrame에서 스폰된다(README 규칙).
    this._towerProjectiles = [];

    // 탑 탭 레벨업 연출(렌더 전용 임시 상태) - towerId -> { shakeUntilMs, flashUntilMs,
    // levelUpText, levelUpStartMs }. main.js가 BattleController.tryLevelUpTower() 결과를
    // triggerTowerTapFx()로 넘겨주면 다음 draw()부터 반영된다.
    this._towerTapFx = new Map();

    // 층 시작 연출(docs/balance.md §4 "지역 이름을 보여줘") - hud.floor가 바뀐 순간 지역 이름을
    // 트랙 위에 잠깐 띄운다. floorLabel 배지는 "10층 보스 1/2"만 넣기에도 좁아 별도 배너로 둔다.
    this._lastHudFloor = null;
    this._floorBannerText = '';
    this._floorBannerUntilMs = 0;

    // 젬 기술 v3 이펙트(skillCast/effectImmune/적 effects). particles/shake는 CanvasRenderer가 꽂는다
    // (파티클 풀 하나, 기존 화면 흔들림 재사용).
    this._skillFx = new SkillFx();
    this.particles = null;
    this.shake = null;
    this._frame = 0; // 결계 테두리 2프레임 교대용 카운터
    this._brightProjectiles = new Map(); // 색(또는 공격 연출 시트 키) -> 한 단계 밝은 투사체 시트(캔버스), 북 버프 중 사용
    this._brightSheetFn = (key, img) => this._brightSheet(key, img);
    this._enemyScale = 2; // 적 그리기 배율(_drawEnemies가 매 프레임 갱신)
    this._enemyOrder = []; // 그리기 순서용 재사용 배열(_laneCache 항목)
    this._laneCache = new Map(); // 적 id -> { enemy, lane, u, range, off, footY, seen }
    this._laneFrame = 0;
    this._seenRevives = new WeakSet(); // 이미 파편을 뿌린 wallRevived 이벤트
    this._seenWallHits = new WeakSet(); // 이미 타격 이펙트·소리를 낸 wallDamaged/wallBlocked 이벤트
    this._wallRng = createRng(0x5a11); // 성벽 타격 높이 흔들기·음높이(Math.random 금지)
    this._monsterFx = new MonsterFx(); // 몬스터 타격·사망(assets/effects/monster)
    this._atkFx = new GuardianAttackFx(); // 수호자 일반 공격 시전·명중·잔상(attack_manifest.json)
    this._hud = null; // 투사체를 쏜 순간의 레벨·이펙트 설정(_spawnTowerProjectile)
    this._fxBattle = null; // 새 전투면 남은 사망 연출을 버린다
    this._spiritFlash = [0, 0, 0, 0, 0]; // 수호자 칸별 남은 번쩍 프레임
    this._seenSpiritEvents = new WeakSet();
  }

  // 투사체 시트를 팔레트 한 단계 밝은 색으로 바꾼 캔버스(처음 한 번만 만들어 캐시).
  _brightSheet(color, img) {
    let c = this._brightProjectiles.get(color);
    if (!c) this._brightProjectiles.set(color, (c = brightCopy(img)));
    return c;
  }

  // hud = { floor, remainingEnemies, totalEnemies, tag('normal'|'elite'|'boss'), towerLevels[],
  // towerCosts[], gold }. tag/레벨·비용 표시는 docs/balance.md §2·§6, battle.md §3 요구사항
  // (상단 바 + 탑 아래 레벨/비용 표시) 때문에 battleState 자체가 아니라 BattleController/
  // playerState가 쥔 진행도 정보를 별도로 받는다(BattleState는 그 숫자들을 모른다).
  // itemIcons = 아이템 아이콘(Map<id, imgState>) - 모래시계 상태 아이콘용.
  draw(ctx, rect, battleState, now, assets, hud, paused = false, itemIcons = null) {
    if (!battleState) return;
    this._frame += 1;
    if (battleState !== this._fxBattle) {
      this._fxBattle = battleState;
      this._monsterFx.reset();
      this._atkFx.reset();
    }
    this._hud = hud;
    this._assets = assets;

    // 모래시계 정지 중 - 걷기 프레임을 정지 시작 시각에 고정한다(멈춘 적만).
    const frozen = !!battleState.frozen;
    if (!frozen || this._freezeNow == null) this._freezeNow = now;

    // 일시정지 중에는 배경 프레임만 멈춘다(탑 공격/대기 애니메이션은 기존처럼 now를 그대로 씀) -
    // paused가 풀리는 순간의 now로 다시 흐르기 시작하도록 멈춘 시점만 기억한다.
    if (!paused || this._bgFrozenNow == null) this._bgFrozenNow = now;
    const bgNow = paused ? this._bgFrozenNow : now;

    if (hud?.floor != null && hud.floor !== this._lastHudFloor) {
      this._lastHudFloor = hud.floor;
      if (hud.chapter) {
        this._floorBannerText = hud.chapter;
        this._floorBannerUntilMs = now + 2200;
      }
    }

    this._rebirths = hud?.rebirths ?? 0; // 층 배지 옆 "환생 N" 자리(_computeLayout)
    const layout = this._computeLayout(rect);
    this._area = rect; // 데미지 숫자 clamp 범위(전투 영역 전체)
    const towers = battleState.towers || [];
    this._dev = { layout, assets, now }; // devShoot용(마지막 프레임)

    // 전투 그림은 패널 안에서만 - 넓은 화면에서 막 나온 몬스터가 패널 밖 검은 띠 위에 그려지지 않게.
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();

    const bg = this._drawBackground(ctx, layout.bgRect, assets, bgNow, hud?.floor ?? 1);

    this._drawFloorLabel(ctx, layout.floorLabel, hud, assets);
    if (layout.rebirthTag) this._drawRebirthTag(ctx, layout.rebirthTag, hud.rebirths);
    this._drawWallHealthBar(ctx, layout.wallBar, battleState, assets);
    this._spawnReviveParticles(layout.track, battleState, assets, now); // 넉백 오프셋을 적 그리기 전에 걸어 첫 프레임 튐 방지
    this._drawEnemies(ctx, layout.track, battleState.enemies || [], battleState.events || [], towers, assets, now, battleState, paused);
    this._skillFx.update(battleState, layout.track, assets, now, this.particles, this.shake);
    this._skillFx.draw(ctx, battleState, layout.track, assets, now, rect);
    if (battleState.wallShieldSec > 0) {
      this._drawWallShield(ctx, layout.track, battleState.events || []);
      this._drawStatusIcon(ctx, layout.wallBar, itemIcons, 'barrier', String(Math.ceil(battleState.wallShieldSec)), frozen ? 1 : 0, assets);
    }
    if (frozen) {
      // 회색 틴트 - 불투명 픽셀 체커 디더(반투명 알파 없음), 적이 걷는 길 위.
      ctx.fillStyle = ditherPattern(ctx, '#6a6672');
      ctx.fillRect(layout.track.x, layout.track.y, layout.track.width, layout.track.height);
      this._drawStatusIcon(ctx, layout.wallBar, itemIcons, 'hourglass', String(Math.ceil(Math.max(battleState._freeze?.normal ?? 0, battleState._freeze?.boss ?? 0))), 0, assets);
    }
    this._updateTowerAnimations(battleState, layout, towers, assets, now);
    this._drawTowers(ctx, layout.towerArea, towers, assets, now, hud, bg, battleState.summon, rect, bgNow);
    this._drawSpirits(ctx, layout.towerArea, towers, assets, now, battleState);
    this._atkFx.drawCasts(ctx, assets, now); // 수호자 스프라이트 앞
    this._drawTowerProjectiles(ctx, assets, now, battleState);
    this._drawSpiritFx(ctx, layout.track, battleState);
    this._monsterFx.drawSprites(ctx, assets, now, assets?.enemySpriteRules?.displayScale ?? 2);
    this._atkFx.drawHits(ctx, assets, now); // 몬스터 앞
    this._drawEdgeFog(ctx, layout.bgRect); // 몬스터·이펙트 위 - 어둠 속에서 걸어 나온다
    this._drawEventOverlays(ctx, layout, battleState, assets);
    this._drawFloorStartBanner(ctx, layout.track, now);
    // 궁극기·대폭발 컷인 - 일시정지·결과창(부활 팝업 포함)이 뜨면 바로 지운다. 전투는 멈추지 않는다.
    if (paused || battleState.status !== 'active') this._skillFx.cutin = null;
    else if (this._skillFx.cutin) this._drawCutin(ctx, assets, rect, now, towers, hud);
    ctx.restore();
  }

  // 스트립은 덮어써서 여기선 안 그리고 패널에 그린다(canvasRenderer.renderStrip).
  _drawCutin(ctx, assets, rect, now, towers, hud) {
    drawCutin(ctx, assets, rect, this._skillFx.cutin, now, (color) => {
      const i = towers.findIndex((tw) => tw.color === color);
      return assets?.towerAnims?.get(lookAnimKey(assets.towerAnims, 'idle', color, lookGrade(hud?.towerLevels?.[i] ?? 0, hud?.towerLookTiers)));
    });
  }

  // 전투 영역 오른쪽 끝 어둠 띠(EDGE_FOG_*). 바깥쪽일수록 촘촘하다.
  _drawEdgeFog(ctx, bgRect) {
    const right = bgRect.x + bgRect.width;
    for (let level = 0; level < EDGE_FOG_TILES.length; level++) {
      const x0 = snapPx(right - (EDGE_FOG_TILES.length - level) * EDGE_FOG_STEP);
      ctx.fillStyle = fogPattern(ctx, level);
      ctx.fillRect(x0, bgRect.y, snapPx(x0 + EDGE_FOG_STEP) - x0, bgRect.height);
    }
  }

  // 결계 두루마리(docs/items.md B3, 7장 "성벽 앞 코드 사각형") - 방어선(track.x)에 세로 테두리. 적 공격이
  // 막힌 프레임(wallBlocked elapsedMs 0 = 이번 틱에 생긴 이벤트)엔 1프레임 밝게 번쩍인다.
  // #386cbc/#8cc4ee 2프레임 교대 깜빡임(fillRect 픽셀 테두리, 원본 1px = 화면 2px), 막힌 프레임은 밝은 색으로.
  _drawWallShield(ctx, track, events) {
    const flash = events.some((e) => e.type === 'wallBlocked' && e.elapsedMs === 0);
    const bright = flash || Math.floor(this._frame / SHIELD_BLINK_FRAMES) % 2 === 1;
    const x = Math.round(track.x) - 4;
    const y = Math.round(track.y) + 1;
    const w = 8;
    const h = Math.round(track.height) - 2;
    const b = 2;
    ctx.save();
    ctx.fillStyle = bright ? '#8cc4ee' : '#386cbc';
    ctx.fillRect(x, y, w, b);
    ctx.fillRect(x, y + h - b, w, b);
    ctx.fillRect(x, y, b, h);
    ctx.fillRect(x + w - b, y, b, h);
    ctx.restore();
  }

  // 성벽 HP 바 오른쪽 위 상태 아이콘(14x14 x2) + 남은 초(ui/font white). index = 오른쪽부터 몇 번째(모래시계와 겹치지 않게).
  _drawStatusIcon(ctx, wallBar, itemIcons, id, text, index, assets) {
    const size = 14 * 2;
    const fontMeta = assets?.uiFont;
    const fontState = getUiFont(assets, 'white');
    const hasFont = !!(fontMeta?.chars && uiReady(fontState));
    // 아이콘 + 숫자 묶음이 바 오른쪽 끝(일시정지 버튼 앞)에서 끝나게 - 숫자 폭은 폰트 widths로 계산.
    let textW = 14;
    if (hasFont) {
      textW = 1;
      for (const c of text) textW += fontMeta.widths[c] - 1;
      textW *= 2;
    }
    const groupW = size + 4 + textW;
    const x = Math.round(wallBar.x + wallBar.width - 4 - groupW - index * (groupW + 8)); // 일시정지 버튼과 4px 띄움
    const y = Math.round(wallBar.y - size / 2);
    const icon = itemIcons?.get(id);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    if (uiReady(icon)) drawImageSnapped(ctx, icon.img, x, y, size, size);
    else drawItemIconFallback(ctx, id, x, y, size);
    if (hasFont) {
      drawDamage(ctx, fontState.img, fontMeta, text, x + size + 4 + textW / 2, Math.round(y + size / 2 - fontMeta.cellH), 2);
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.font = getFontString(12, true);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      drawText(ctx, text, x + size + 2, y + size / 2);
    }
    ctx.restore();
  }

  // 부활(docs/items.md C3) - 새 wallRevived 이벤트마다 한 번, 성벽(방어선) 앞에 금색 빛 파편(#f2d264/#c28a20, 흰색 없음).
  // 이벤트는 입력(팝업 탭) 시점에 생겨 렌더 전에 이미 한 틱 늙어 있으므로 elapsedMs 대신 WeakSet으로 "처음 본" 것을 가린다.
  _spawnReviveParticles(track, battleState, assets, now) {
    if (!this.particles) return;
    for (const e of battleState.events || []) {
      if ((e.type !== 'wallRevived' && !e.phoenix) || this._seenRevives.has(e)) continue; // 부활 아이템 / 불사조 정령 회복(같은 금색 파편)
      this._seenRevives.add(e);
      if (e.knocked) this._reviveShockwave(track, battleState, e, assets, now);
      const n = 36;
      for (let i = 0; i < n; i++) {
        const angle = (i / n) * Math.PI * 2;
        const speed = 90 + (i % 3) * 40;
        this.particles.spawn({
          x: track.x,
          y: track.y + track.height * ((i + 0.5) / n),
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 40,
          life: 520 + (i % 4) * 60,
          color: i % 2 === 0 ? '#f2d264' : '#c28a20',
          size: 4 + (i % 3),
          shape: 'rect',
          battle: true,
        });
      }
    }
  }

  // 지역 이름 배너가 떠 있나(임무 완료 띠가 차례를 기다린다).
  floorBannerActive(now) {
    return this._floorBannerUntilMs > now;
  }

  // 지역 이름 배너 - 2.2초 보이고 마지막 0.4초 동안 페이드아웃.
  _drawFloorStartBanner(ctx, track, now) {
    const remaining = this._floorBannerUntilMs - now;
    if (remaining <= 0) return;
    const fadeMs = 400;
    const alpha = clamp(remaining / fadeMs, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(13, 10, 16, 0.55)';
    const barH = Math.max(18, track.height * 0.22);
    const barY = track.y + track.height / 2 - barH / 2;
    ctx.fillRect(track.x, barY, track.width, barH);
    ctx.fillStyle = '#f0e6ff';
    ctx.font = getFontString(Math.max(11, barH * 0.5), true);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawText(ctx, this._floorBannerText, track.x + track.width / 2, barY + barH / 2);
    ctx.restore();
  }

  // CanvasRenderer가 탑/적 화면 좌표를 구해 파티클·빔 이펙트를 그릴 때 쓰는 공개 래퍼.
  getLayout(rect) {
    return this._computeLayout(rect);
  }

  // 전투 영역 화면 좌표(x,y)가 탑 5개 중 하나의 발판 위면 그 인덱스, 아니면 null - 보드
  // 드래그/탭과 안 섞이게 main.js가 "전투 영역 안의 탭만" 호출한다(docs/balance.md §4).
  hitTestTower(towerArea, towers, assets, x, y) {
    const { frameW, frameH } = this._towerFrameSize(assets, towerArea);
    const feet = this._computeTowerFootPositions(towerArea, frameH);
    for (let i = 0; i < towers.length; i++) {
      const foot = feet[i];
      if (!foot) continue;
      if (x >= foot.x - frameW / 2 && x <= foot.x + frameW / 2 && y >= foot.y - frameH && y <= foot.y) return i;
    }
    return null;
  }

  // main.js가 BattleController.tryLevelUpTower(index)의 결과(성공/실패)를 넘겨준다 -
  // 성공하면 반짝임 + "Lv N" 뜨는 글자, 실패(골드 부족)하면 짧게 흔들림.
  triggerTowerTapFx(towerId, success, now, newLevel) {
    let fx = this._towerTapFx.get(towerId);
    if (!fx) {
      fx = {};
      this._towerTapFx.set(towerId, fx);
    }
    if (success) {
      fx.flashUntilMs = now + 500;
      fx.levelUpText = `Lv ${newLevel}`;
      fx.levelUpStartMs = now;
      fx.levelUpEndMs = now + 700;
    } else {
      fx.shakeUntilMs = now + 220;
    }
  }

  // 작은 탑 아이콘(강화 팝업 카드 등 전투 화면 밖에서도 재사용) - idle 애니메이션 0프레임을
  // 정지 그림으로 그린다. 로드 실패 시 _drawTowerFallback과 같은 색 도형으로 대신한다.
  // 석상 원본은 왼쪽을 본다(assets/statues/README.md) - 전투 화면 탑과 같은 방향(오른쪽)을
  // 보도록 여기서도 좌우 반전한다(_drawTowers의 ctx.scale(-1,1)과 같은 패턴).
  // grade = 수호자 모습 등급(guardianFx.lookGrade) - 초상은 그 등급 idle 0번 프레임.
  drawTowerIcon(ctx, assets, color, cx, cy, size, grade = 1) {
    const animData = assets?.towerAnims?.get(lookAnimKey(assets?.towerAnims, 'idle', color, grade));
    if (animData && animData.state.loaded && !animData.state.failed) {
      const scale = size / animData.frameH;
      const w = animData.frameW * scale;
      const h = animData.frameH * scale;
      ctx.save();
      ctx.translate(snapPx(cx), 0);
      ctx.scale(-1, 1);
      drawImageSnapped(ctx, animData.state.img, 0, 0, animData.frameW, animData.frameH, -w / 2, cy - h / 2, w, h);
      ctx.restore();
    } else {
      this._drawTowerFallback(ctx, { x: cx, y: cy + size / 2 }, size * 0.8, size, color);
    }
  }

  getEnemyPos(track, enemy) {
    return this._enemyPixelPos(track, enemy);
  }

  _computeLayout(rect) {
    const barHeight = Math.max(14, rect.height * 0.09);
    const rowY = rect.y + 6;
    const gap = 6;

    // 한 줄에 왼쪽부터 층 표시 - 성벽 HP 바(일시정지 버튼은 재화 바 오른쪽으로 옮김).
    // 층 배지는 box_floor(9-slice) 테두리가 위아래 5px씩 고정으로 먹어서 barHeight 그대로면
    // 글자가 테두리를 덮는다 - 배지만 더 높게 잡고 줄 높이를 거기에 맞춘다(탑 영역은 그만큼 내려간다).
    const floorHeight = barHeight + 12;
    const barY = rowY + (floorHeight - barHeight) / 2;
    // 폭은 "120층☠"(3자리 + 보스 마커)가 테두리 안에 들어갈 만큼(docs/balance.md §4·§6).
    const floorLabel = { x: rect.x + 6, y: rowY, width: Math.max(90, rect.width * 0.24), height: floorHeight };
    // 환생 1회 이상이면 배지 오른쪽에 "환생 N" 칸 - 성벽 바가 그만큼 짧아진다(docs/rebirth.md 9장).
    const tagW = this._rebirths > 0 ? Math.round(rect.width * 0.11) : 0;
    const rebirthTag = tagW ? { x: floorLabel.x + floorLabel.width + gap, y: rowY, width: tagW, height: floorHeight } : null;
    const wallBarX = floorLabel.x + floorLabel.width + gap + (tagW && tagW + gap);
    const wallBar = { x: wallBarX, y: barY, width: rect.x + rect.width - 6 - wallBarX, height: barHeight };

    const contentY = rowY + floorHeight + 6;
    const contentHeight = rect.y + rect.height - contentY - 6;

    // 왼쪽 약 30% = 성벽 + 탑 5개, 나머지 = 적이 걷는 길(docs/battle.md §3).
    const towerAreaWidth = rect.width * 0.3;
    const towerArea = {
      x: rect.x + 6,
      y: contentY,
      width: towerAreaWidth - 14,
      height: contentHeight,
    };
    // 성벽은 더 이상 코드로 따로 그리지 않는다 - 배경 시트(신단 영역)에 이미 그려져 있다.
    // track.x가 towerArea 바로 오른쪽(8px 벽 폭 + 여백)에서 시작해 그 경계를 그대로 쓴다.
    const track = {
      x: rect.x + towerAreaWidth + 4,
      y: contentY,
      width: rect.width - towerAreaWidth - 10,
      height: contentHeight,
    };
    // towerArea + 벽 영역 + track을 합친 영역(HUD 줄 아래, 양쪽 6px 여백) - 층별 배경을
    // 그 안쪽에 그린다(manifest.json의 신단(0~46)/길(46~150) 레이아웃이 이 폭 기준).
    const content = { x: rect.x + 6, y: contentY, width: rect.width - 12, height: contentHeight };
    // 층 배경은 패널(= frame) 가로 끝까지, 세로는 content만큼(_drawBackground).
    const bgRect = { x: rect.x, y: contentY, width: rect.width, height: contentHeight };

    return { floorLabel, rebirthTag, wallBar, towerArea, track, content, bgRect };
  }

  // assets/backgrounds - 전투 패널 안쪽에 가장 먼저 그리는 층별 배경. manifest.json이나 해당
  // 층 시트가 없으면 아무것도 안 그려 기존 단색 패널(_drawBattlePanel)이 그대로 보이게 둔다.
  // 그려졌으면 {theme, frame}을 돌려줘서 _drawTowers가 같은 프레임으로 받침을 그리게 한다.
  _drawBackground(ctx, rect, assets, now, floor) {
    const manifest = assets?.bgManifest;
    if (!manifest?.sheets) return null;
    const { theme, name } = pickBackgroundSheetName(manifest, floor);
    const sheetState = assets?.bgSheets?.get(name);
    if (!sheetState?.loaded || sheetState.failed) return null;

    const frameW = manifest.frameW ?? DEFAULT_BG_FRAME_W;
    const frameH = manifest.frameH ?? DEFAULT_BG_FRAME_H;
    const frames = manifest.frames ?? DEFAULT_BG_FRAMES;
    const frameMs = manifest.frameMs ?? DEFAULT_BG_FRAME_MS;
    const frame = Math.floor(now / frameMs) % frames;

    // 배율 = BG_FRAME_SCALE x s(frame 배율) 고정 - 레이아웃이 basis 고정 px라 모든 기기에서 같은 모양,
    // 세로는 같은 양(80 중 아래 약 12.5px)만 잘린다. 위쪽(뒷벽) 기준, 좌표는 기기 px로 스냅.
    const scale = (rect.width / FRAME_NATIVE_W) * BG_FRAME_SCALE;
    const drawW = snapPx(frameW * scale);
    const drawH = snapPx(frameH * scale);
    const offsetX = snapPx(rect.x);
    const offsetY = snapPx(rect.y);

    ctx.save();
    ctx.fillStyle = BG_FALLBACK_FILL;
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();
    ctx.imageSmoothingEnabled = false;
    drawImageSnapped(ctx, sheetState.img, frame * frameW, 0, frameW, frameH, offsetX, offsetY, drawW, drawH);
    ctx.restore();

    return { theme, frame };
  }

  // panels/box_floor(9-slice) - 층수 표시 박스(README). 숫자는 계속 코드로 그린다. 보스층은
  // 해골, 엘리트층은 보라 다이아몬드 마커를 층수 옆에 붙인다(docs/balance.md §4·§6).
  // "환생 N" 작은 글자 두 줄(위 = 환생, 아래 = N) - 칸 폭에 맞게 줄인다.
  _drawRebirthTag(ctx, rect, n) {
    const [word, num] = [t('rebirth.btn'), String(n)];
    ctx.save();
    let px = Math.max(8, rect.height * 0.3);
    ctx.font = getFontString(px, true);
    const w = textWidth(ctx, word);
    if (w > rect.width) ctx.font = getFontString((px = Math.max(7, (px * rect.width) / w)), true);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#c48ce6';
    const cx = rect.x + rect.width / 2;
    drawText(ctx, word, cx, rect.y + rect.height * 0.3);
    ctx.font = getFontString(px * 1.25, true);
    ctx.fillStyle = HUD_CONFIG.text.primary;
    drawText(ctx, num, cx, rect.y + rect.height * 0.72);
    ctx.restore();
  }

  _drawFloorLabel(ctx, rect, hud, assets) {
    ctx.save();
    const path = 'panels/box_floor.png';
    const state = getUi(assets, path);
    const meta = getUiMeta(assets, path);
    if (uiReady(state) && meta?.slice) {
      ctx.imageSmoothingEnabled = false;
      drawNine(ctx, state.img, meta.slice, rect.x, rect.y, snap(rect.width), snap(rect.height));
    } else {
      ctx.fillStyle = HUD_CONFIG.panel.raised;
      ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
      ctx.strokeStyle = HUD_CONFIG.panel.raisedBorder;
      ctx.lineWidth = 1;
      ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1);
    }

    const tag = hud?.tag;
    const marker = tag === 'boss' ? '☠' : tag === 'elite' ? '✦' : '';
    const floorText = hud?.label ?? `${t('battle.floor', { floor: hud?.floor ?? 1 })}${marker}`; // label = 경쟁 판 "웨이브 N"

    ctx.fillStyle = tag === 'boss' ? '#ff6b6b' : tag === 'elite' ? '#c58cff' : HUD_CONFIG.text.primary;
    // 테두리(5px x2)를 넘지 않게 - 3자리 층 + 마커나 더 긴 번역 문구에서 글자가 박스를 덮었다.
    const maxTextWidth = rect.width - 14;
    const fontPx = Math.max(9, rect.height * 0.42 * (hud?.label ? 0.8 : 1)); // 경쟁 판 "웨이브 N"은 80%
    ctx.font = getFontString(fontPx, true);
    const tw = textWidth(ctx, floorText);
    if (tw > maxTextWidth) {
      ctx.font = getFontString(Math.max(9, (fontPx * maxTextWidth) / tw), true);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawText(ctx, floorText, rect.x + rect.width / 2, rect.y + rect.height / 2);
    ctx.restore();
  }

  // buttons/btn_pause(16x16 고정, 2배) - 일시정지 버튼(README). 이미지가 없으면 기존
  // 돌출 패널 + 막대 두 개(||) 도형으로 폴백한다.
  // icons/wall(16x16 고정) + gauges/hp_frame(가로 3-slice) + fill_red/yellow/green(README).
  // HP 숫자는 계속 코드로 그린다. 이미지가 없으면 기존 2중 사각형 폴백.
  _drawWallHealthBar(ctx, barRect, battleState, assets) {
    const max = battleState.wallMaxHealth || 1;
    let cur = clamp(battleState.wallHealth ?? max, 0, max);
    // 수리 망치 - 회복량만큼 비운 상태에서 이벤트 길이 동안 차오르는 트윈(ease-out).
    // 수리 망치 회복 / 부활(0 -> 50%) 모두 같은 트윈.
    const healed = battleState.events?.find((e) => e.type === 'wallHealed' || e.type === 'wallRevived');
    if (healed?.durationMs) {
      const p = clamp(healed.elapsedMs / healed.durationMs, 0, 1);
      cur = clamp(cur - healed.amount * (1 - p) * (1 - p), 0, max);
    }
    const ratio = cur / max;

    ctx.save();
    ctx.imageSmoothingEnabled = false;

    const iconSize = 16 * 2;
    const iconCx = barRect.x + iconSize / 2;
    const iconDrawn = drawFixedImage(ctx, assets, 'icons/wall.png', iconCx, barRect.y + barRect.height / 2, 2);
    const gaugeX = iconDrawn ? barRect.x + iconSize + 4 : barRect.x;
    const gaugeWidth = iconDrawn ? barRect.width - iconSize - 4 : barRect.width;

    const framePath = 'gauges/hp_frame.png';
    const frameState = getUi(assets, framePath);
    const frameMeta = getUiMeta(assets, framePath);
    if (uiReady(frameState) && frameMeta?.slice && frameMeta?.fill) {
      const k = 2;
      const w = snap(gaugeWidth, k);
      const h = Math.max(frameState.img.height * k, barRect.height);
      drawNine(ctx, frameState.img, frameMeta.slice, gaugeX, barRect.y, w, h, k);

      const { x: fx, y: fy, h: fh, padRight } = frameMeta.fill;
      const fillColorPath = ratio > 0.5 ? 'gauges/fill_green.png' : ratio > 0.2 ? 'gauges/fill_yellow.png' : 'gauges/fill_red.png';
      const fillState = getUi(assets, fillColorPath);
      const fillW = Math.max(0, (w - fx * k - padRight * k) * ratio);
      if (uiReady(fillState) && fillW > 0) {
        drawImageSnapped(ctx, fillState.img, 0, 0, fillState.img.width, fillState.img.height, gaugeX + fx * k, barRect.y + fy * k, fillW, fh * k);
      }
      this._setWallGauge(gaugeX + fx * k, barRect.y + fy * k, w - fx * k - padRight * k, fh * k);
    } else {
      this._setWallGauge(gaugeX, barRect.y, gaugeWidth, barRect.height);
      ctx.fillStyle = '#2a2f3a';
      ctx.fillRect(gaugeX, barRect.y, gaugeWidth, barRect.height);
      ctx.fillStyle = ratio > 0.5 ? '#2ecc71' : ratio > 0.2 ? '#f1c40f' : '#e74c3c';
      ctx.fillRect(gaugeX, barRect.y, gaugeWidth * ratio, barRect.height);
      ctx.strokeStyle = '#55606f';
      ctx.lineWidth = 1;
      ctx.strokeRect(gaugeX + 0.5, barRect.y + 0.5, gaugeWidth - 1, barRect.height - 1);
    }

    ctx.fillStyle = '#ffffff';
    ctx.font = getFontString(Math.max(9, barRect.height * 0.45));
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    const g = this._wallGauge; // 게이지 안쪽 칸 가운데(틀 두께가 위아래 달라 바 가운데와 다르다)
    drawText(ctx, `${Math.ceil(cur)} / ${max}`, g.x + g.width / 2, g.y + g.height / 2);
    ctx.restore();
  }

  // 피격 플래시(_drawEventOverlays)가 칠할 게이지 안쪽 칸 - 매 프레임 같은 객체를 고쳐 쓴다.
  _setWallGauge(x, y, width, height) {
    const g = (this._wallGauge ??= { x: 0, y: 0, width: 0, height: 0 });
    g.x = x;
    g.y = y;
    g.width = width;
    g.height = height;
  }

  // 탑 5개의 발 기준(bottom-center) 좌표. 왼쪽/오른쪽 2열 지그재그(TOWER_SLOTS), 위에서부터
  // 채운다(가운데 정렬이 아니라 위쪽 정렬 - 영역이 좁을 때 양 끝이 영역 밖으로 밀려나는 것을
  // 막는다). band는 가장 빽빽한 열(왼쪽 3개) 기준 1칸 - _towerFrameSize가 이 band를 꽉 채우는
  // 크기로 스프라이트를 맞춰 돌려준다(사용자 확인: 빈틈없이 꽉 차 보여도 된다).
  _computeTowerFootPositions(towerArea, frameH) {
    const band = towerArea.height / 3;
    const y0 = towerArea.y + frameH; // 맨 위 탑 발 - 스프라이트가 영역 위쪽 경계에 맞물리게
    const leftX = towerArea.x + towerArea.width * TOWER_LAYOUT_CONFIG.columns.left;
    const rightX = towerArea.x + towerArea.width * TOWER_LAYOUT_CONFIG.columns.right;

    let leftN = 0;
    let rightN = 0;
    return TOWER_SLOTS.map((col) => {
      if (col === 'left') return { x: leftX, y: y0 + leftN++ * band };
      // 오른쪽 열은 왼쪽 열 사이사이(반 칸 어긋남)에 와야 지그재그가 된다.
      return { x: rightX, y: y0 + (rightN++ + 0.5) * band };
    });
  }

  // 전투 영역이 좁으면(모바일 고정 비율 캔버스 등) 탑 5개 + 상태 라벨이 영역을 벗어나거나
  // 겹치지 않는 선에서 최대한 크게 그린다. 가장 빽빽한 열(왼쪽, 3개)이 세로 공간을 3등분해
  // 빈틈없이 채우는 크기가 기준 - 사용자 확인: 그 열이 꽉 차 보이는 정도는 괜찮음.
  _towerFrameSize(assets, towerArea) {
    const manifest = assets?.towerManifest;
    const frameW0 = manifest?.frameW ?? DEFAULT_TOWER_FRAME_W;
    const frameH0 = manifest?.frameH ?? DEFAULT_TOWER_FRAME_H;
    const manifestScale = manifest?.drawScale ?? DEFAULT_TOWER_DRAW_SCALE;

    let scale = manifestScale;
    if (towerArea) {
      const band = towerArea.height / 3;
      // 발 밑에 레벨/비용 2줄을 적을 자리(약 32%)를 비워둔다 - 안 그러면 다음 칸 탑과 겹친다.
      const labelReserve = 0.32;
      const fitScale = band > 0 ? (band * (1 - labelReserve)) / frameH0 : 0.5;
      scale = Math.max(0.5, Math.min(manifestScale, fitScale));
    }
    return { frameW: frameW0 * scale, frameH: frameH0 * scale, scale };
  }

  // 탑 index의 발사 위치(muzzle) - manifest.muzzle(원본 좌표) × drawScale + 발 기준 탑
  // 왼쪽 위(assets/towers/README.md). 투사체 스폰과 towerLaunchPoint(빔/파티클 목적지) 둘
  // 다 이 메서드로 좌표를 구한다.
  _towerMuzzlePosition(towerArea, index, assets, color = null) {
    const { frameW, frameH, scale } = this._towerFrameSize(assets, towerArea);
    const muzzle = assets?.towerManifest?.muzzle ?? DEFAULT_TOWER_MUZZLE;
    const foot = this._computeTowerFootPositions(towerArea, frameH)[index];
    if (!foot) return null;
    // 공격 시트에 자기 muzzle과 배율이 있으면(수호자 - 지팡이 결정) 그 그림 기준으로 구한다.
    const own = color ? assets?.towerAnims?.get(`tower_attack_${color}`) : null;
    if (own?.muzzle && own.drawScale) {
      return {
        x: foot.x - (own.frameW * own.drawScale) / 2 + own.muzzle.x * own.drawScale,
        y: foot.y - own.frameH * own.drawScale + own.muzzle.y * own.drawScale,
      };
    }
    return {
      x: foot.x - frameW / 2 + muzzle.x * scale,
      y: foot.y - frameH + muzzle.y * scale,
    };
  }

  // 정령 자리(왼쪽 위 + 한 변 + 배율) - 그 수호자 줄의 바깥쪽(왼쪽 줄 = 왼쪽 바깥, 오른쪽 줄 = 성벽 쪽), 수호자와 같은 배율.
  // 왼쪽 줄은 화면 테두리에서 1px 안쪽이 되게 수호자에 붙이고, 오른쪽 줄은 1px(원본) 띄운다(art/spirits/compose_ingame.py와 같은 자리).
  _spiritRect(towerArea, index, assets, color, now) {
    const own = assets?.towerAnims?.get(`tower_idle_${color}`);
    const { frameW, frameH, scale } = this._towerFrameSize(assets, towerArea);
    const foot = this._computeTowerFootPositions(towerArea, frameH)[index];
    if (!foot) return null;
    const s = own?.drawScale ?? scale;
    const half = (own?.drawScale ? own.frameW * s : frameW) / 2;
    const size = SPIRIT_SIZE * s;
    const left = TOWER_SLOTS[index] === 'left';
    const bob = Math.round(Math.sin((now / SPIRIT_BOB_MS + index / 5) * Math.PI * 2)) * s;
    return { x: snapPx(left ? foot.x - half - size : foot.x + half + s), y: snapPx(foot.y - SPIRIT_FLOAT_PX * s - size + bob), size, scale: s };
  }

  // 장착한 정령 5마리(battleState.spirits). 소환 연출 중에는 안 그린다. 발동(속성 spiritProc, 수호 회복, 재물 처치)이면 그 정령만 번쩍.
  _drawSpirits(ctx, towerArea, towers, assets, now, battleState) {
    const spirits = battleState.spirits;
    if (!spirits || battleState.summon?.active) return;
    for (const e of battleState.events || []) {
      const at = e.type === 'spiritProc' ? e.towerIndex : e.type === 'wallHealed' ? e.spiritTower : e.type === 'enemyDie' && spirits[e.killerTower]?.role === 'wealth' ? e.killerTower : null;
      if (at == null || this._seenSpiritEvents.has(e)) continue;
      this._seenSpiritEvents.add(e);
      this._spiritFlash[at] = SPIRIT_FLASH_FRAMES;
    }
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    for (let i = 0; i < towers.length; i++) {
      const sp = spirits[i];
      const r = sp && this._spiritRect(towerArea, i, assets, towers[i].color, now);
      if (!r) continue;
      const flash = this._spiritFlash[i] > 0;
      if (flash) this._spiritFlash[i] -= 1;
      drawSpirit(ctx, assets, sp.id, sp.element, r.x, r.y, r.scale, now + i * 130, flash ? 'bright' : null);
    }
    ctx.restore();
  }

  // 뇌신 기린 연쇄 번개: 맞은 적들 사이에만 금색 번개 조각(수호자·정령에서 이어지는 선 없음). 한 마리면 그 적 위로 한 줄.
  _drawSpiritFx(ctx, track, battleState) {
    for (const e of battleState.events || []) {
      if (e.type !== 'spiritProc' || e.key !== 'storm_kirin') continue;
      const pts = [];
      for (const id of e.enemyIds) {
        const enemy = battleState.enemies.find((x) => x.id === id);
        if (enemy) pts.push(this._enemyPixelPos(track, enemy));
      }
      if (pts.length === 1) pts.push({ x: pts[0].x, y: pts[0].y - 24 });
      const blink = Math.floor(e.elapsedMs / 60) % 2;
      const STEPS = 6;
      for (let i = 0; i + 1 < pts.length; i++) {
        for (let s = 0; s <= STEPS; s++) {
          const k = s / STEPS;
          const off = s === 0 || s === STEPS ? 0 : s % 2 === blink ? 4 : -4; // 지그재그, 60ms마다 뒤집힘
          ctx.fillStyle = s % 2 ? '#f2d264' : '#c28a20';
          ctx.fillRect(snapPx(pts[i].x + (pts[i + 1].x - pts[i].x) * k - 2), snapPx(pts[i].y + (pts[i + 1].y - pts[i].y) * k + off - 2), 4, 4);
        }
      }
    }
  }

  // 투사체(탑 공격)의 출발점. towerId로 찾은 탑의 muzzle 좌표를 돌려준다 - 전투 이벤트
  // 오버레이(파티클)와 퍼즐->탑 빔 둘 다 이 메서드로 목적지를 구한다.
  towerLaunchPoint(towerArea, towers, towerId, assets) {
    const index = towers.findIndex((t) => t.id === towerId);
    if (index < 0) return null;
    return this._towerMuzzlePosition(towerArea, index, assets, towers[index].color);
  }

  // fxNow = 일시정지 때 멈추는 시계(bgNow) - 레벨 구간 이펙트(guardianFx.js)용.
  _drawTowers(ctx, towerArea, towers, assets, now, hud, bg, summon, panelRect, fxNow = now) {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    const { frameW, frameH, scale } = this._towerFrameSize(assets, towerArea);
    const feet = this._computeTowerFootPositions(towerArea, frameH);
    const summonReady = summon?.active && this._summonAssetsReady(assets);
    const summonCfg = summonReady ? { staggerMs: assets.summonManifest.staggerMs, frameMs: assets.summonManifest.frameMs } : null;
    const fxTiers = hud?.guardianFx && assets?.guardianFxManifest ? hud.towerFxTiers : null;

    // 레벨 구간 이펙트 fx_back(tier 5)은 모든 수호자·Lv 글자보다 먼저 - 큰 기운이 이웃 Lv 글자를 가린다.
    for (let i = 0; fxTiers && i < towers.length; i++) {
      const tower = towers[i];
      const foot = feet[i];
      const own = assets.towerAnims?.get(`tower_idle_${tower.color}`);
      if (!foot || !own?.drawScale) continue;
      const slot = summonCfg ? pickSummonFrame(summon.elapsedMs, i, summonCfg) : null;
      if (slot && !slot.done) continue;
      const fx = this._towerTapFx.get(tower.id);
      const shakeX = fx?.shakeUntilMs > now ? Math.sin((fx.shakeUntilMs - now) * 0.9) * 2.5 : 0;
      drawGuardianFxBack(ctx, assets, tower.color, fxTier(hud.towerLevels?.[i] ?? 0, fxTiers), snapPx(foot.x + shakeX), foot.y, own.drawScale, fxNow + i * FX_SLOT_STAGGER_MS);
    }

    for (let i = 0; i < towers.length; i++) {
      const tower = towers[i];
      const foot = feet[i];
      if (!foot) continue;
      const anim = this._ensureTowerAnim(tower.id);
      const fx = this._towerTapFx.get(tower.id);

      let shakeX = 0;
      if (fx?.shakeUntilMs > now) {
        const remain = fx.shakeUntilMs - now;
        shakeX = Math.sin(remain * 0.9) * 2.5;
      }
      const drawX = foot.x + shakeX;

      const slot = summonCfg ? pickSummonFrame(summon.elapsedMs, i, summonCfg) : null;

      if (slot && !slot.started) {
        // 시작 전 슬롯 - 받침만 그린다(석상도 기둥도 아직 없음, README).
        ctx.save();
        ctx.translate(snapPx(drawX), 0);
        ctx.scale(-1, 1);
        this._drawPlinth(ctx, assets, bg, tower.color, -frameW / 2, foot.y - frameH, scale);
        ctx.restore();
      } else if (slot && !slot.done && this._summonColorReady(assets, tower.color)) {
        this._drawSummonSlot(ctx, panelRect, assets, bg, tower.color, drawX, foot, frameW, frameH, scale, slot.frame, lookGrade(hud?.towerLevels?.[i] ?? 0, hud?.towerLookTiers));
      } else {
        // 소환 연출이 끝났거나(slot.done), 연출이 없거나(에셋 로딩 실패) - 기존 idle/attack.
        // 석상은 공격 프레임이 없다(assets/statues/README.md) - tower_attack_{색}가 로드돼
        // 있을 때만 쓰고, 없으면 attack 모드에서도 idle을 그린다(네온만 맥동, 몸은 안 움직임).
        // 레벨 등급 시트(guardianFx.lookAnimKey) - 공격 중에도 같은 등급. 프레임 수·타이밍은 시트 그대로.
        const attackKey = `tower_attack_${tower.color}`;
        // 특수 잼 시전 중(guardianCast.js)이면 공격 프레임 대신 idle 시트로 만든 시전 포즈 - 투사체는 그대로 나간다.
        const castEl = now - (this._skillFx.castStartMs[tower.color] ?? -Infinity);
        const pose = assets?.castManifest?.pose;
        const posing = !!pose && castEl < pose.frames * pose.frameMs;
        const isAttackAnim = !posing && anim.mode === 'attack' && assets?.towerAnims?.has(attackKey);
        const grade = lookGrade(hud?.towerLevels?.[i] ?? 0, hud?.towerLookTiers);
        const animData = assets?.towerAnims?.get(lookAnimKey(assets?.towerAnims, isAttackAnim ? 'attack' : 'idle', tower.color, grade));

        const flash = fx?.flashUntilMs > now;
        if (animData && animData.state.loaded && !animData.state.failed) {
          const frame = this._towerFrameIndex(anim, animData, now, isAttackAnim);
          const x0 = snapPx(drawX);
          // 레벨 구간 이펙트(수호자만, 설정에서 끄면 0). 이펙트 시트는 좌우 대칭이라 반전 없이 그린다.
          const tier = fxTiers && animData.drawScale ? fxTier(hud.towerLevels?.[i] ?? 0, fxTiers) : 0;
          const fxT = fxNow + i * FX_SLOT_STAGGER_MS;
          const s = animData.drawScale;
          // 석상 원본은 왼쪽을 보고 있다(assets/statues/README.md) - 적은 오른쪽에서 오므로
          // 좌우 반전해서 적을 보게 한다(ctx.scale(-1,1), 기존 적 스프라이트 반전과 같은 패턴).
          ctx.save();
          if (flash) {
            ctx.shadowColor = '#ffe066';
            ctx.shadowBlur = frameW * 0.6;
          }
          ctx.translate(x0, 0);
          ctx.scale(-1, 1);
          this._drawPlinth(ctx, assets, bg, tower.color, -frameW / 2, foot.y - frameH, scale);
          ctx.restore();
          if (tier) drawGuardianFxBehind(ctx, assets, tower.color, tier, x0, foot.y, s, fxT);
          if (s) drawCastBack(ctx, assets, tower.color, castEl, x0, foot.y, s);
          ctx.save();
          ctx.translate(x0, 0);
          ctx.scale(-1, 1);
          // 시트에 drawScale이 있으면(수호자 20x26) 그 배율로, 없으면 높이를 칸에 맞춘다. 폭은 시트 비율대로.
          const drawH = animData.drawScale ? animData.frameH * animData.drawScale : frameH;
          const drawW = animData.frameW * (drawH / animData.frameH);
          if (!(posing && drawCastPose(ctx, assets, animData, tower.color, castEl, foot.y, tier, i, fxNow, (c, x, y, k) => this._drawGuardianHat(c, tower.color, x, y, k)))) {
            if (tier) drawGuardianOutline(ctx, assets, animData, tier, frame, -drawW / 2, foot.y - drawH, s, fxNow, i, isAttackAnim && frame === animData.fireFrame);
            if (flash) {
              ctx.shadowColor = '#ffe066';
              ctx.shadowBlur = frameW * 0.6;
            }
            drawImageSnapped(ctx, 
              animData.state.img,
              frame * animData.frameW,
              0,
              animData.frameW,
              animData.frameH,
              -drawW / 2,
              foot.y - drawH,
              drawW,
              drawH
            );
            if (animData.drawScale) this._drawGuardianHat(ctx, tower.color, -drawW / 2, foot.y - drawH, drawW / animData.frameW);
          }
          ctx.restore();
          if (tier) drawGuardianFxFront(ctx, assets, tower.color, tier, x0, foot.y, s, fxT);
          // 구슬은 포즈가 끝난 뒤에도 잠깐 오른다 - 그사이 공격 시트로 바뀌어도 머리 위치는 idle 시트 기준.
          if (s) drawCastFront(ctx, assets, isAttackAnim ? assets.towerAnims.get(lookAnimKey(assets.towerAnims, 'idle', tower.color, grade)) : animData, tower.color, castEl, x0, foot.y);
        } else {
          ctx.save();
          if (flash) {
            ctx.shadowColor = '#ffe066';
            ctx.shadowBlur = frameW * 0.6;
          }
          this._drawTowerFallback(ctx, { x: drawX, y: foot.y }, frameW, frameH, tower.color);
          ctx.restore();
        }
      }

      this._drawTowerLevelLabel(ctx, foot, frameW, hud, i);
      if (fx?.levelUpEndMs > now) this._drawTowerLevelUpFloat(ctx, foot, frameW, fx, now);
    }
    ctx.restore();
  }

  // assets/summon/manifest.json이 로드돼 있고(frameMs 배열 존재) 타이밍 계산에 쓸 수 있으면
  // true - 실패(fetch 실패로 {})했으면 false라 _drawTowers가 연출 없이 idle로 바로 그린다.
  _summonAssetsReady(assets) {
    return !!assets?.summonManifest?.frameMs?.length;
  }

  // 색 하나의 pillar_back/statue_summon/pillar_front 세 시트가 모두 로드됐는지 - 하나라도
  // 실패했으면 그 탑만 idle로 바로 보여준다(README "로딩 실패하면 연출 없이").
  _summonColorReady(assets, color) {
    return ['pillar_back', 'statue_summon', 'pillar_front'].every((prefix) => {
      const a = assets?.summonAnims?.get(`${prefix}_${color}`);
      return a?.state?.loaded && !a.state.failed;
    });
  }

  // 소환 연출 한 슬롯: 받침 → pillar_back → statue_summon → pillar_front(README 그리기 순서).
  // 빛기둥은 석상 왼쪽 위 기준 (-8,-24) 네이티브 px(x 배율)에 그리고, 전투 패널(panelRect)
  // 밖으로 넘치면 clip한다. drawX/foot은 _drawTowers가 이미 구한 발 좌표를 그대로 쓴다.
  _drawSummonSlot(ctx, panelRect, assets, bg, color, drawX, foot, frameW, frameH, scale, frame, grade = 1) {
    const pillarCfg = assets.summonManifest.pillarFrame ?? {};
    const offset = pillarCfg.offsetFromStatue ?? { x: -8, y: -24 };
    const pillarW = (pillarCfg.w ?? 32) * scale;
    const pillarH = (pillarCfg.h ?? 48) * scale;
    const statueLocalX = -frameW / 2;
    const statueLocalY = foot.y - frameH;
    const pillarLocalX = statueLocalX + offset.x * scale;
    const pillarLocalY = statueLocalY + offset.y * scale;

    ctx.save();
    ctx.beginPath();
    ctx.rect(panelRect.x, panelRect.y, panelRect.width, panelRect.height);
    ctx.clip();
    ctx.translate(snapPx(drawX), 0);
    ctx.scale(-1, 1);

    this._drawPlinth(ctx, assets, bg, color, statueLocalX, statueLocalY, scale);
    this._drawSummonFrame(ctx, assets.summonAnims.get(`pillar_back_${color}`), frame, pillarLocalX, pillarLocalY, pillarW, pillarH);
    // 수호자(idle 시트에 drawScale이 있는 그림)는 석상 소환 시트 대신 자기 idle 첫 프레임을
    // statueShowFrame부터 그린다 - 안 그러면 빛기둥 속에 예전 석상이 잠깐 보였다가 바뀐다.
    const own = assets?.towerAnims?.get(lookAnimKey(assets?.towerAnims, 'idle', color, grade));
    if (own?.drawScale) {
      if (frame >= (assets.summonManifest.statueShowFrame ?? 6) && own.state.loaded && !own.state.failed) {
        const w = own.frameW * own.drawScale;
        const h = own.frameH * own.drawScale;
        drawImageSnapped(ctx, own.state.img, 0, 0, own.frameW, own.frameH, -w / 2, foot.y - h, w, h);
        this._drawGuardianHat(ctx, color, -w / 2, foot.y - h, own.drawScale);
      }
    } else {
      this._drawSummonFrame(ctx, assets.summonAnims.get(`statue_summon_${color}`), frame, statueLocalX, statueLocalY, frameW, frameH);
    }
    this._drawSummonFrame(ctx, assets.summonAnims.get(`pillar_front_${color}`), frame, pillarLocalX, pillarLocalY, pillarW, pillarH);

    ctx.restore();
  }

  // 겨울 산타 모자 - 가디언 몸과 같은 (반전된) 변환 안에서, 시트 프레임 왼쪽 위 (x, y)·배율 s 기준.
  _drawGuardianHat(ctx, color, x, y, s) {
    const img = this._winter.guardianHat(color);
    if (!img) return;
    const g = this._winter.cfg.guardianHats;
    drawImageSnapped(ctx, img, x + g.offsetX * s, y + g.offsetY * s, g.w * s, g.h * s);
  }

  _drawSummonFrame(ctx, animEntry, frame, x, y, w, h) {
    if (!animEntry?.state?.loaded || animEntry.state.failed) return;
    drawImageSnapped(ctx, animEntry.state.img, frame * animEntry.frameW, 0, animEntry.frameW, animEntry.frameH, x, y, w, h);
  }

  // assets/backgrounds/plinths/{theme}_{color}.png - 석상 발밑 받침. 배경이 안 그려졌으면(bg
  // null) 테마를 모르니 그리지 않는다. statueLocalX/Y는 호출자가 이미 적용한 좌우 반전 변환
  // 안의 석상 왼쪽 위 좌표이므로, 오프셋도 같은 변환 안에서 그대로 더해 반전을 같이 받는다.
  _drawPlinth(ctx, assets, bg, color, statueLocalX, statueLocalY, scale) {
    if (!bg) return;
    const plinthState = assets?.bgPlinths?.get(`${bg.theme}_${color}`);
    if (!plinthState?.loaded || plinthState.failed) return;

    const plinthCfg = assets?.bgManifest?.plinth ?? {};
    const srcFrameW = plinthCfg.frameW ?? DEFAULT_PLINTH_FRAME_W;
    const srcFrameH = plinthCfg.frameH ?? DEFAULT_PLINTH_FRAME_H;
    const frames = plinthCfg.frames ?? DEFAULT_PLINTH_FRAMES;
    const frame = bg.frame % frames;

    const dx = statueLocalX + PLINTH_OFFSET_NATIVE.x * scale;
    const dy = statueLocalY + PLINTH_OFFSET_NATIVE.y * scale;
    drawImageSnapped(ctx, plinthState.img, frame * srcFrameW, 0, srcFrameW, srcFrameH, dx, dy, srcFrameW * scale, srcFrameH * scale);
  }

  // 탑 발 아래에 "Lv N / 다음 비용"을 작게 표시한다. 골드가 모자라면 비용을 붉게
  // (docs/balance.md §2 - 탭하면 바로 레벨업, 확인 창 없음, 비용은 코드로 그린다).
  _drawTowerLevelLabel(ctx, foot, frameW, hud, index) {
    const level = hud?.towerLevels?.[index];
    if (level == null) return;

    const lineH = Math.max(8, frameW * 0.3);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = getFontString(lineH, true);
    ctx.fillStyle = '#e8e8e8';
    drawText(ctx, `Lv${level}`, foot.x, foot.y + 1);
    ctx.restore();
  }

  _drawTowerLevelUpFloat(ctx, foot, frameW, fx, now) {
    const t = Math.min(1, (now - fx.levelUpStartMs) / (fx.levelUpEndMs - fx.levelUpStartMs));
    ctx.save();
    ctx.globalAlpha = 1 - t;
    ctx.fillStyle = '#ffe066';
    ctx.font = getFontString(Math.max(11, frameW * 0.5), true);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawText(ctx, fx.levelUpText, foot.x, foot.y - frameW * 0.8 - t * 14);
    ctx.restore();
  }

  // mode==='attack'이고 attack 애니메이션이 실제로 로드돼 있으면(isAttackAnim) 6프레임을
  // fireFrame마다 한 번 재생(루프 없음). 그 외(idle, 또는 attack 프레임이 없는 석상)는 4프레임을
  // 탑마다 어긋난 오프셋(idleOffsetMs)으로 계속 루프한다.
  _towerFrameIndex(anim, animData, now, isAttackAnim) {
    if (isAttackAnim) {
      const frameMs = animData.frameMs ?? DEFAULT_ATTACK_FRAME_MS;
      const frames = animData.frames ?? DEFAULT_ATTACK_FRAMES;
      const frame = Math.floor((now - anim.attackStartMs) / frameMs);
      return Math.min(frames - 1, Math.max(0, frame));
    }
    const frameMs = animData.frameMs ?? DEFAULT_IDLE_FRAME_MS;
    const frames = animData.frames ?? DEFAULT_IDLE_FRAMES;
    return Math.floor((now + anim.idleOffsetMs) / frameMs) % frames;
  }

  _drawTowerFallback(ctx, foot, frameW, frameH, color) {
    const radius = Math.min(frameW, frameH) * 0.4;
    const cx = foot.x;
    const cy = foot.y - frameH * 0.5;
    ctx.fillStyle = '#5a5f6b';
    ctx.beginPath();
    ctx.ellipse(cx, foot.y - radius * 0.2, radius * 1.1, radius * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = GEM_COLOR_BY_ID.get(color) ?? '#cccccc';
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  _ensureTowerAnim(towerId) {
    let anim = this._towerAnimStates.get(towerId);
    if (!anim) {
      anim = {
        mode: 'idle',
        attackStartMs: 0,
        firedProjectile: false,
        idleOffsetMs: hashOffset(towerId),
        volley: [],
      };
      this._towerAnimStates.set(towerId, anim);
    }
    return anim;
  }

  // 새로 발생한 towerAttack 이벤트마다 그 탑의 공격 애니메이션을 처음부터 재생한다(이미
  // 공격 중이어도 덮어써서 "처음부터 다시" 되게 한다). 이후 매 프레임, 공격 중인 탑의
  // 애니메이션 진행을 보고 fireFrame에 도달한 순간 투사체를 스폰하고, 끝나면 idle로 되돌린다.
  _updateTowerAnimations(battleState, layout, towers, assets, now) {
    const { towerArea, track } = layout;
    const enemies = battleState.enemies || [];

    for (const event of battleState.events || []) {
      if (event.type !== 'towerAttack' || this._seenTowerAttacks.has(event)) continue;
      this._seenTowerAttacks.add(event);

      const towerIndex = towers.findIndex((t) => t.id === event.towerId);
      if (towerIndex < 0) continue;
      const tower = towers[towerIndex];
      const anim = this._ensureTowerAnim(tower.id);
      const enemy = enemies.find((e) => e.id === event.targetEnemyId);
      // 정령 추가 사격 - 수호자 공격 동작 없이 정령 자리에서 바로 출발(한 단계 작은 투사체).
      if (event.spirit) {
        const r = this._spiritRect(towerArea, towerIndex, assets, tower.color, now);
        if (r && enemy) this._spawnTowerProjectile(tower, { x: r.x + r.size / 2, y: r.y + r.size / 2 }, this._enemyPixelPos(track, enemy), now, event, towerIndex, 0, 0, true);
        else battleState.resolveTowerAttack(event); // 그릴 수 없으면 피해만(예약 피해가 남지 않게)
        continue;
      }
      const shot = { event, fallbackPos: enemy ? this._enemyPixelPos(track, enemy) : null };
      // 아직 fireFrame 전인 공격 동작이 있으면(같은 순간의 여러 발, 연쇄로 이어진 발) 그 동작에 합쳐 연사한다.
      if (anim.mode === 'attack' && !anim.firedProjectile) {
        anim.volley.push(shot);
        continue;
      }
      anim.mode = 'attack';
      anim.attackStartMs = now;
      anim.firedProjectile = false;
      anim.volley = [shot];
    }

    for (let i = 0; i < towers.length; i++) {
      const tower = towers[i];
      const anim = this._ensureTowerAnim(tower.id);
      if (anim.mode !== 'attack') continue;

      const attackData = assets?.towerAnims?.get(`tower_attack_${tower.color}`);
      const frameMs = attackData?.frameMs ?? DEFAULT_ATTACK_FRAME_MS;
      const frames = attackData?.frames ?? DEFAULT_ATTACK_FRAMES;
      const fireFrame = attackData?.fireFrame ?? DEFAULT_ATTACK_FIRE_FRAME;
      const frame = Math.floor((now - anim.attackStartMs) / frameMs);

      if (frame >= fireFrame && !anim.firedProjectile) {
        anim.firedProjectile = true;
        const muzzle = this._towerMuzzlePosition(towerArea, i, assets, tower.color);
        for (let k = 0; k < anim.volley.length; k++) {
          const { event, fallbackPos } = anim.volley[k];
          const enemy = enemies.find((e) => e.id === event.targetEnemyId);
          const targetPos = enemy ? this._enemyPixelPos(track, enemy) : fallbackPos;
          const bend = k === 0 ? 0 : VOLLEY_BENDS[1 + ((k - 1) % (VOLLEY_BENDS.length - 1))];
          if (targetPos && muzzle) this._spawnTowerProjectile(tower, muzzle, targetPos, now, event, i, k * VOLLEY_GAP_MS, bend);
        }
        anim.volley = [];
      }

      if (frame >= frames) anim.mode = 'idle';
    }
  }

  // 개발용(?dev=1 H/K 키): 맨 앞 몬스터에게 석상 투사체 1발 - 실제 사격과 같은 투사체 -> resolveTowerAttack 경로.
  // kill이면 남은 HP만큼, 아니면 1. 석상 색은 쏠 때마다 차례로 바꾼다.
  devShoot(battleState, kill = false) {
    const d = this._dev;
    const target = battleState?.enemies?.filter((e) => e.state === 'alive').sort((a, b) => b.progress - a.progress)[0];
    const towers = battleState?.towers ?? [];
    if (!d || !target || towers.length === 0) return false;
    this._devTurn = ((this._devTurn ?? -1) + 1) % towers.length;
    const tower = towers[this._devTurn];
    const from = this.towerLaunchPoint(d.layout.towerArea, towers, tower.id, d.assets);
    const st = this._skillFx.enemyState(target);
    const to = { x: st.frontX ?? this._enemyPixelPos(d.layout.track, target).x, y: st.bodyY ?? this._enemyPixelPos(d.layout.track, target).y };
    if (!from) return false;
    this._spawnTowerProjectile(tower, from, to, d.now, {
      targetEnemyId: target.id, towerId: tower.id, color: tower.color, damage: kill ? Math.ceil(target.currentHealth) : 1, fromModifier: true,
    }, this._devTurn);
    return true;
  }

  // delayMs: 연사의 뒤쪽 발 - 그 시간만큼 늦게 출발한다(그 전엔 안 그림).
  // bend: 거리 대비 휨(0 = 직선). 2차 베지어 조절점을 출발-도착 중점에서 수직으로 dist*bend만큼 민다.
  // small = 정령 추가 사격(시전 연출 없음, 한 단계 작은 배율).
  _spawnTowerProjectile(tower, from, to, now, hitEvent, index, delayMs = 0, bend = 0, small = false) {
    const speed = tower.stats?.projectileSpeed ?? DEFAULT_PROJECTILE_SPEED;
    const dist = Math.hypot(to.x - from.x, to.y - from.y);
    const nx = dist > 0 ? -(to.y - from.y) / dist : 0;
    const ny = dist > 0 ? (to.x - from.x) / dist : 0;
    const durationMs = Math.max(80, (dist / speed) * 1000);
    // 공격 연출 tier는 쏜 순간의 레벨로 고정(비행 중 강화해도 이 발은 그대로). 설정을 끄면 0.
    const hud = this._hud;
    const atkTier = hud?.guardianFx && hud.towerFxTiers ? fxTier(hud.towerLevels?.[index] ?? 0, hud.towerFxTiers) : 0;
    const assets = this._assets;
    const fullScale = assets?.towerAnims?.get(`tower_attack_${tower.color}`)?.drawScale ?? assets?.towerAnims?.get(`tower_idle_${tower.color}`)?.drawScale ?? 0;
    const atkScale = small && fullScale ? Math.max(SPIRIT_SHOT_SHRINK, fullScale - SPIRIT_SHOT_SHRINK) : fullScale;
    const atkFlip = to.x < from.x; // 시트는 오른쪽으로 쏘는 방향
    if (!small && delayMs === 0 && atkScale && atkCfg(assets.guardianAtkManifest, 'cast', atkTier, tower.color)) this._atkFx.cast(atkTier, tower.color, from.x, from.y, atkScale, atkFlip, now);
    this._towerProjectiles.push({
      color: tower.color,
      atkTier,
      atkScale,
      atkFlip,
      atkRot: quantizeAngle(to.x - from.x, to.y - from.y), // 직선 비행이라 쏠 때 한 번
      buffed: !!hitEvent?.buffed, // 분노의 북 - 한 단계 밝은 시트
      small,
      fromX: from.x,
      fromY: from.y,
      toX: to.x,
      toY: to.y,
      bend,
      ctrlX: (from.x + to.x) / 2 + nx * dist * bend,
      ctrlY: (from.y + to.y) / 2 + ny * dist * bend,
      startMs: now + delayMs,
      durationMs,
      hitEvent,
    });
  }

  // projectile_{색} 시트(8x8, 4프레임, 루프)를 중심 기준 drawScale배로 그린다. 로딩 실패
  // 시에만 기존 색 점으로 폴백한다(assets/towers/README.md). 투사체가 목표에 도달하는
  // 순간(t>=1) battleState.resolveTowerAttack을 호출해 실제 피해를 적용한다 - 피해는
  // 공격 시점이 아니라 투사체 충돌 시점에 들어가야 하기 때문(core는 이 타이밍을 모른다).
  _drawTowerProjectiles(ctx, assets, now, battleState) {
    if (this._towerProjectiles.length === 0) return;
    const scale = assets?.towerManifest?.drawScale ?? DEFAULT_TOWER_DRAW_SCALE;
    const next = [];
    for (const p of this._towerProjectiles) {
      const t = (now - p.startMs) / p.durationMs;
      if (t < 0) {
        next.push(p); // 연사 대기 중인 발.
        continue;
      }
      if (t >= 1) {
        if (p.hitEvent) {
          // 맞은 점 = 몬스터 앞쪽 가장자리·몸 가운데(지난 프레임 위치). 이미 죽은 목표면 아무것도 안 그린다.
          const target = battleState.enemies?.find((e) => e.id === p.hitEvent.targetEnemyId && e.state === 'alive');
          if (target) {
            const st = this._skillFx.enemyState(target);
            const hx = st.frontX ?? p.toX;
            const hy = st.bodyY ?? p.toY;
            const m = assets?.guardianAtkManifest;
            if (p.atkScale && atkCfg(m, 'hit', p.atkTier, p.color)) {
              this._atkFx.hit(p.atkTier, p.color, hx, hy, p.atkScale, p.atkFlip, now);
              if (p.atkTier >= (m.residue?.fromTier ?? 4) && atkCfg(m, 'residue', 0, p.color)) {
                this._atkFx.residue(target.id, p.color, st.footX ?? hx, st.footY ?? p.toY, p.atkScale, p.atkFlip, now);
              }
            } else this._monsterFx.hit(p.color, hx, hy, now); // 새 에셋이 없으면 예전 hit_{색}
          }
          this._skillFx.onTowerHit(battleState, p.hitEvent, now);
          battleState.resolveTowerAttack(p.hitEvent);
        }
        continue;
      }
      next.push(p);

      // 2차 베지어(조절점이 중점이면 직선과 같다). 휜 발은 진행 방향으로 매 프레임 기울인다.
      const u = 1 - t;
      const x = u * u * p.fromX + 2 * u * t * p.ctrlX + t * t * p.toX;
      const y = u * u * p.fromY + 2 * u * t * p.ctrlY + t * t * p.toY;
      const rot = p.bend ? quantizeAngle(u * (p.ctrlX - p.fromX) + t * (p.toX - p.ctrlX), u * (p.ctrlY - p.fromY) + t * (p.toY - p.ctrlY)) : p.atkRot;
      const projData = assets?.towerProjectiles?.get(p.color);

      ctx.save();
      ctx.imageSmoothingEnabled = false;
      const atk = p.atkScale ? atkCfg(assets?.guardianAtkManifest, 'proj', p.atkTier, p.color) : null;
      if (atk && drawAtkSprite(ctx, assets, 'proj', p.atkTier, p.color, atkFrame(atk, now - p.startMs), x, y, p.atkScale, p.atkFlip, p.buffed ? this._brightSheetFn : null, rot)) {
        // 수호자 레벨 구간 투사체(그렸음). 새 에셋 로드 실패면 아래 예전 projectile_{색}.
      } else if (projData && projData.state.loaded && !projData.state.failed) {
        const ps = p.small ? Math.max(1, scale - 1) : scale;
        const w = projData.frameW * ps;
        const h = projData.frameH * ps;
        const frame = Math.floor((now - p.startMs) / projData.frameMs) % projData.frames;
        const sheet = p.buffed ? this._brightSheet(p.color, projData.state.img) : projData.state.img;
        drawImageSnapped(ctx, sheet, frame * projData.frameW, 0, projData.frameW, projData.frameH, x - w / 2, y - h / 2, w, h);
      } else {
        ctx.fillStyle = GEM_COLOR_BY_ID.get(p.color) ?? '#ffffff';
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    this._towerProjectiles = next;
  }

  _enemyPixelPos(track, enemy) {
    const progress = clamp(enemy.progress ?? 0, 0, 1);
    const x = track.x + track.width * (1 - progress);
    return { x, y: this._enemyFootY(track, enemy) };
  }

  // 보스 줄: 살아 있는 다른 보스가 안 쓰는 줄을 가운데 -> 하단 -> 상단 순으로. 다 찼으면 가운데.
  _bossLane() {
    for (const lane of BOSS_LANE_ORDER) {
      let taken = false;
      for (const c of this._laneCache.values()) {
        if (c.lane === lane && c.enemy.rank === 'boss' && c.enemy.state === 'alive') { taken = true; break; }
      }
      if (!taken) return lane;
    }
    return BOSS_LANE_ORDER[0];
  }

  // 적 id별 줄 번호·흩기(원본 px) 캐시 - 처음 볼 때 한 번만 해시. 흩기 범위가 바뀌면(디버그 토글) 그 값만 다시 계산.
  _laneEntry(enemy) {
    let c = this._laneCache.get(enemy.id);
    if (!c) {
      const lane = enemy.rank === 'boss' ? this._bossLane() : hashLane(String(enemy.id), ENEMY_LANE_COUNT);
      c = { enemy, lane, u: jitter01(enemy.id), range: -1, off: 0, footY: 0, seen: 0 };
      this._laneCache.set(enemy.id, c);
    }
    c.enemy = enemy;
    const range = LANE_JITTER.enabled ? LANE_JITTER[enemy.rank] ?? LANE_JITTER.normal : 0;
    if (c.range !== range) {
      c.range = range;
      c.off = range > 0 ? Math.round((c.u * 2 - 1) * range) : 0;
    }
    return c;
  }

  // 적 발 y(정수 px) = 줄 가운데 + 적마다 고정 흩기. 그리기·투사체·FX·데미지 숫자·성벽 타격이 전부 이 값을 쓴다.
  _enemyFootY(track, enemy) {
    const c = this._laneEntry(enemy);
    const laneSize = track.height / ENEMY_LANE_COUNT;
    const y = track.y + (c.lane + 0.5) * laneSize;
    if (c.off === 0) return Math.round(y);
    const lim = Math.max(0, Math.floor(laneSize / 2) - 1); // 자기 줄 칸 안에서만(이웃 줄·전투 영역 밖으로 안 나감)
    return Math.round(y + clamp(c.off * this._enemyScale, -lim, lim));
  }

  // enemy.rank별 그리기 배율. 엘리트는 늘 spriteRules.eliteScale, 보스는 "이미지가 작으면만
  // 키운다"(docs/balance.md §4) - frameH는 실제 로드된 프레임의 네이티브 높이(px).
  _rankScale(rank, frameH, rules) {
    if (rank === 'elite') return rules.eliteScale ?? 1.5;
    if (rank === 'boss') {
      const small = rules.bossScaleIfSmall;
      if (small && frameH != null && frameH <= small.maxFrameH) return small.scale;
      return 1;
    }
    return 1;
  }

  // 부활 충격파(docs/ads.md) - 성벽 전체 높이 wall_block + 소리 + 강한 흔들림, 밀린 적마다 slideMs ease-out 미끄러짐과 피격 번쩍 1회.
  _reviveShockwave(track, battleState, e, assets, now) {
    const frameH = assets?.monsterFxAnims?.get('wall_block')?.frameH ?? 32;
    this._monsterFx.wallHit('wall_block', track.x, track.y + track.height / 2, now, track.height / frameH);
    audio.play('wall_block');
    const fxCfg = assets?.effectsConfig;
    const shake = fxCfg?.shakePresets?.[e.shake];
    if (shake && fxCfg.settings?.screenShake !== false) this.shake?.(shake.amount * (fxCfg.settings?.intensity ?? 1), shake.life);
    const flashMs = assets?.monsterFxManifest?.hit?.flashMs ?? 70;
    for (const k of e.knocked) {
      const enemy = battleState.enemies.find((x) => x.id === k.enemyId);
      if (!enemy) continue;
      const st = this._skillFx.enemyState(enemy);
      st.kbPx = k.dist * track.width;
      st.kbStartMs = now;
      st.kbMs = e.slideMs || 1;
      st.flashUntil = now + flashMs;
    }
  }

  // 성벽 타격(monster manifest.wall) - 이 적이 낸 새 wallDamaged/wallBlocked마다 한 번, 방어선(x)·몸 가운데(y ± jitterY)에
  // 스프라이트 + 소리. 이벤트는 durationMs 동안 남아 있으니 처음 본 것만. 방해요소 피해(sourceEnemyId 없음)는 여기 안 걸린다.
  _spawnWallHits(enemy, events, x, bodyY, assets, now, scale) {
    for (const e of events) {
      if (e.sourceEnemyId !== enemy.id || this._seenWallHits.has(e)) continue;
      const blocked = e.type === 'wallBlocked' && e.source === 'enemy';
      if (e.type !== 'wallDamaged' && !blocked) continue;
      this._seenWallHits.add(e);
      const w = assets?.monsterFxManifest?.wall ?? {};
      const hitAtMs = w.hitAtMs ?? 60;
      const j = w.jitterY ?? 3;
      const big = (w.bigRanks ?? ['elite', 'boss']).includes(enemy.rank);
      const key = blocked ? 'wall_block' : big ? 'wall_hit_l' : 'wall_hit_s';
      const dy = Math.floor(this._wallRng() * (2 * j + 1)) - j;
      this._monsterFx.wallHit(key, x, bodyY + dy * scale, now + hitAtMs);
      if (blocked) audio.play('wall_block', { delayMs: hitAtMs });
      else if (big) audio.play('wall_hit_heavy', { delayMs: hitAtMs });
      else audio.play('wall_hit', { step: 1 + Math.floor(this._wallRng() * 3), delayMs: hitAtMs });
    }
  }

  _drawEnemies(ctx, track, enemies, events, towers, assets, now, battleState = null, paused = false) {
    const laneSize = track.height / ENEMY_LANE_COUNT;
    const baseShapeSize = Math.min(laneSize * 0.6, 40);
    const rules = assets?.enemySpriteRules ?? {};
    const displayScale = rules.displayScale ?? 2;
    const walkFrameMs = rules.frameMs?.walk ?? 110;
    const knockMs = assets?.skillManifest?.skills?.line?.knockbackMs ?? 120;
    const hitFx = assets?.monsterFxManifest?.hit ?? {};
    const flashMs = hitFx.flashMs ?? 70;
    const hitKnockMs = hitFx.knockbackMs ?? 80;
    const hitKnockPx = (hitFx.knockbackPx ?? 1) * displayScale; // 원본 1px = 화면 배율만큼
    this._enemyScale = displayScale; // _enemyPixelPos의 흩기 배율

    // 프레임 시작에 발 y를 캐시 항목에 한 번 계산해 두고, 그 값(같으면 스폰 순서)으로만 정렬 - 아래 적이 앞.
    // 이번 프레임 enemies에 없는 id는 캐시에서 지운다. 배열·항목은 매 프레임 재사용.
    const frame = ++this._laneFrame;
    const order = this._enemyOrder;
    order.length = 0;
    for (const e of enemies) {
      const c = this._laneEntry(e);
      c.footY = this._enemyFootY(track, e);
      c.seen = frame;
      order.push(c);
    }
    if (this._laneCache.size > order.length) {
      for (const [id, c] of this._laneCache) if (c.seen !== frame) this._laneCache.delete(id); // 사라진 적이 있을 때만 훑는다
    }
    this._sortEnemies(order);

    this._atkFx.drawResidues(ctx, assets, now); // 바닥 잔상 - 몬스터 뒤, 바닥 위
    this._monsterFx.tickWarm(assets); // 미리 만들기 한 단계
    this._monsterFx.drawDying(ctx, assets, now); // 죽어 가는 몸은 살아 있는 몬스터 뒤에

    for (const entry of order) {
      const enemy = entry.enemy;
      const pos = this._enemyPixelPos(track, enemy);
      const outline = RANK_OUTLINE[enemy.rank];

      const dead = enemy.state === 'dead'; // 로직은 이미 처리됨 - 그림만 MonsterFx로 넘기고 여기선 안 그린다
      // 가장 최근 피격(뒤에서부터 찾는다 - Array.findLast는 오래된 WebView에 없어서 쓰지 않는다).
      let hitEvent = null;
      for (let k = events.length - 1; k >= 0; k--) {
        if (events[k].type === 'enemyHit' && events[k].enemyId === enemy.id) { hitEvent = events[k]; break; }
      }
      const wallHitEvent = events.find((e) => e.type === 'wallDamaged' && e.sourceEnemyId === enemy.id);

      // 피격 = 원본 1px 뒤로 밀렸다 knockbackMs에 복귀(README) - 지속 피해 틱(독)은 번쩍임만. 성벽 공격 = 앞으로 2px 튀어나갔다 복귀.
      let shiftX = 0;
      if (hitEvent && !dead && !DOT_SOURCES.has(hitEvent.source)) shiftX += Math.round(hitKnockPx * Math.max(0, 1 - hitEvent.elapsedMs / hitKnockMs));
      if (wallHitEvent) shiftX -= 2 * Math.sin(clamp(wallHitEvent.elapsedMs / wallHitEvent.durationMs, 0, 1) * Math.PI);
      const fxState = this._skillFx.enemyState(enemy);
      const knockX = this._skillFx.knockOffset(fxState, now, knockMs); // 가시 넉백(렌더 오프셋만).
      shiftX += knockX;
      const baseDrawX = pos.x + shiftX;

      const frames = assets?.enemySprites?.get(enemy.type);
      const loadedFrames = frames?.filter((f) => f && f.loaded && !f.failed);
      // 경직(옐로우) 중에도 걷기 프레임을 경직 시작 시각에 고정한다.
      if (enemy.effects?.stun.time > 1e-9) fxState.stunNow ??= now;
      else fxState.stunNow = null;
      const walkNow = battleState?.isEnemyFrozen?.(enemy) ? this._freezeNow : fxState.stunNow ?? now;
      const frameIndex = loadedFrames?.length ? Math.floor((walkNow + hashOffset(String(enemy.id))) / walkFrameMs) % loadedFrames.length : 0;
      const frame = loadedFrames?.length ? loadedFrames[frameIndex] : null;
      const winterKind = frame ? this._winter.kind(enemy) : 'plain';

      let visualHeight;
      let drawX = baseDrawX;
      let uiCenterX = pos.x; // 이름/HP 바의 중심 x - 기본은 적 논리 위치 그대로(폴백 도형은 여기에 대칭).
      ctx.save();
      if (frame) {
        const frameW = frame.img.naturalWidth;
        const frameH = frame.img.naturalHeight;
        const scale = this._rankScale(enemy.rank, frameH, rules) * displayScale;
        const w = frameW * scale;
        const h = frameH * scale;
        // 이름/HP 바는 투명 여백을 뺀 실제 그림 범위에 맞춘다 - 걷는 프레임마다 포즈가 달라
        // 트림이 흔들리므로(상하/좌우로 들썩이는 원인), 항상 첫 프레임 기준으로 고정해서 쓴다.
        const uiFrame = loadedFrames[0];
        const uiScale = this._rankScale(enemy.rank, uiFrame.img.naturalHeight, rules) * displayScale;
        const uiW = uiFrame.img.naturalWidth * uiScale;
        visualHeight = uiFrame.img.naturalHeight * uiScale - (uiFrame.topTrim ?? 0) * uiScale;
        const pack = enemy.anim?.pack ?? 'other';
        const facing = rules.facing?.[pack] ?? rules.facing?.other ?? 'right';
        const flip = facing === 'right'; // 원본이 오른쪽을 보면 왼쪽으로 걷는 적은 반전해야 함.
        // 겨울 눈가루 = 몸+눈가루를 구운 그림으로 바꿔 그린다(번쩍임·사망 디졸브도 같은 그림이라 같이 움직인다).
        const bodyImg = winterKind === 'dust' ? this._winter.dusted(frame.img) : frame.img;
        this._monsterFx.warm(bodyImg, flip); // 번쩍·사망 그림을 첫 피격 전에 미리(monsterFx.tickWarm)
        // 성벽에 닿는 지점은 화면상 왼쪽(걸어오는 방향의 앞쪽) - 원본 이미지 좌우 폭이 아니라
        // 실제로 그려지는(투명 아닌) 앞쪽 가장자리가 벽면에 닿도록 중심을 뒤로 밀어준다.
        const frontTrim = (flip ? frame.rightTrim : frame.leftTrim) ?? 0;
        drawX = baseDrawX + (w / 2 - frontTrim * scale);
        // 그 보정 때문에 몸체는 pos.x(앞쪽 가장자리)부터 뒤쪽으로만 그려져 더 이상 pos.x 기준
        // 대칭이 아니다 - 이름/HP 바는 실제 보이는 몸통 폭(안정된 첫 프레임 기준)의 중앙에 맞춘다.
        const uiFrontTrim = (flip ? uiFrame.rightTrim : uiFrame.leftTrim) ?? 0;
        const uiBackTrim = (flip ? uiFrame.leftTrim : uiFrame.rightTrim) ?? 0;
        const visibleWidth = Math.max(0, uiW - (uiFrontTrim + uiBackTrim) * uiScale);
        uiCenterX = pos.x + visibleWidth / 2;
        if (dead) {
          // 마지막 프레임 그대로(반전 포함) 재 흩어짐 - 위치는 밀림을 뺀 자리.
          const restX = drawX - shiftX + knockX;
          this._monsterFx.die(enemy, {
            id: enemy.id, img: bodyImg, flip, scale, sx: Math.round(restX - w / 2), sy: Math.round(pos.y - h),
            footX: uiCenterX + knockX, footY: pos.y, bodyY: pos.y - visualHeight / 2, big: isBigMonster(frameW, frameH, enemy.rank),
          }, now, assets);
        } else {
          ctx.imageSmoothingEnabled = false;
          ctx.translate(snapPx(drawX), snapPx(pos.y));
          if (flip) ctx.scale(-1, 1);
          // 엘리트·보스 외곽선: 프레임별로 구워 둔 1px 윤곽을 몸 뒤에(shadowBlur 없이 - 31행).
          if (outline) drawImageSnapped(ctx, rankOutline(frame.img, outline), -w / 2 - scale, -h - scale, w + 2 * scale, h + 2 * scale);
          // 맞은 직후 flashMs 동안 번쩍 버전(flashMap, 프레임별 캐시).
          const img = (hitEvent && hitEvent.elapsedMs < flashMs) || fxState.flashUntil > now ? this._monsterFx.flashImage(bodyImg, assets) : bodyImg;
          drawImageSnapped(ctx, img, -w / 2, -h, w, h); // anchor: feet(아래 가운데) - pos.y가 발 위치.
          // 겨울 산타 모자 - 원본 좌표 그대로, 몸과 같은 반전·배율. 번쩍임은 몸만(모자는 그대로). 체력바는 아래에서 그 위에.
          const hat = winterKind === 'santa' ? this._winter.monsterHat(enemy.type, frameIndex) : null;
          if (hat) drawImageSnapped(ctx, hat.img, -w / 2 + hat.x * scale, -h + hat.y * scale, hat.w * scale, hat.h * scale);
          // 서리 고래 빙결 - 이 적 한 마리에만 모래시계와 같은 회색 체커 디더(빙결 시간 동안).
          if (enemy.spiritFreeze > 0) {
            ctx.fillStyle = ditherPattern(ctx, '#6a6672');
            ctx.fillRect(Math.round(-w / 2), Math.round(-h), Math.round(w), Math.round(h));
          }
        }
      } else {
        const shapeSize = baseShapeSize * this._rankScale(enemy.rank, null, rules);
        visualHeight = shapeSize;
        if (dead) {
          this._monsterFx.die(enemy, { id: enemy.id, img: null, footX: drawX, footY: pos.y, bodyY: pos.y - shapeSize / 2, big: enemy.rank === 'boss' }, now, assets);
        } else {
          this._drawEnemyFallback(ctx, enemy, drawX, pos.y - shapeSize / 2, shapeSize, outline);
        }
      }
      ctx.restore();
      uiCenterX += knockX;
      fxState.frontX = pos.x + shiftX; // 투사체가 맞는 점(앞쪽 가장자리)
      fxState.footX = uiCenterX;
      fxState.footY = pos.y;
      fxState.bodyX = uiCenterX;
      fxState.bodyY = pos.y - visualHeight / 2;
      fxState.headY = pos.y - visualHeight;
      if (!dead && !paused) this._spawnWallHits(enemy, events, track.x, fxState.bodyY, assets, now, displayScale);

      if (!dead) this._drawEnemyLabels(ctx, enemy, uiCenterX, pos.y - visualHeight - 2, baseShapeSize, assets); // README: 바 아래쪽이 머리보다 화면 2px 위.

      // 이 몬스터가 맞은 피격마다 숫자 자리를 갱신한다(그리기는 아래에서 한꺼번에).
      if (hitEvent) {
        for (const e of events) {
          if (e.type !== 'enemyHit' || e.enemyId !== enemy.id) continue;
          let p = this._hitNumberPos.get(e);
          if (!p) this._hitNumberPos.set(e, (p = { x: 0, y: 0 }));
          p.x = pos.x;
          p.y = pos.y - visualHeight;
          p.maxHealth = enemy.maxHealth; // 큰 한 방 판정(죽어서 빠진 뒤에도 남게)
        }
      }
    }

    // 데미지 숫자: 피격마다 하나씩, "쏜 탑 색" 폰트로(README). 독 틱은 작은(1배) 보라 숫자.
    // 큰 한 방(최대 HP x bigHitRatio 이상) = 배율 +bigHitExtraScale(정수, 지금 0 - 폰에서 너무 큼), 처음 120ms 위로 4px 튀었다 돌아온다.
    const bigRatio = assets?.effectsConfig?.battleTime?.bigHitRatio ?? Infinity;
    const bigExtra = assets?.effectsConfig?.battleTime?.bigHitExtraScale ?? 0;
    for (const e of events) {
      if (e.type !== 'enemyHit') continue;
      const p = this._hitNumberPos.get(e);
      if (!p) continue;
      const t = clamp(e.elapsedMs / e.durationMs, 0, 1);
      const poison = e.source === 'poison';
      const tower = towers.find((t2) => t2.id === e.towerId);
      const big = e.damage >= p.maxHealth * bigRatio;
      const bounce = big && e.elapsedMs < 120 ? Math.round(4 * Math.sin((Math.PI * e.elapsedMs) / 120)) : 0;
      this._drawFloatingNumber(ctx, p.x, p.y - bounce, `-${e.damage}`, t, '#ff6b6b', assets, e.spirit ? 'white' : e.buffed ? 'crit' : poison ? 'purple' : tower?.color ?? 'white', (poison ? 1 : 2) + (big ? bigExtra : 0), this._area); // 정령 추가 사격 = 보통(흰) 폰트
    }
  }

  // 그리기 순서 - 아래(발 y가 큰) 적이 앞. 데스크탑 스트립(StripBattleRenderer)은 한 줄이라 x 순서로 바꾼다.
  _sortEnemies(order) {
    order.sort(byFootY);
  }

  // 적 머리 위 HP 바 + 상태 아이콘 + 이름 + (보스) 면역·약점 아이콘.
  _drawEnemyLabels(ctx, enemy, uiCenterX, barBottomY, baseShapeSize, assets) {
    const isBoss = enemy.rank === 'boss';
    const barWidth = baseShapeSize * (isBoss ? 1.8 : 1.3);
    const barTopY = this._drawEnemyHealthBar(ctx, uiCenterX, barBottomY, barWidth, enemy, assets, isBoss);
    const iconTopY = this._skillFx.drawStatusIcons(ctx, assets, enemy, uiCenterX, barTopY - 2);
    const nameY = iconTopY - 2;
    const name = tOr(`names.monster.${enemy.type}`, enemy.name ?? enemy.type ?? '');
    ctx.save();
    ctx.fillStyle = isBoss ? '#ff8a8a' : '#e8e8e8';
    ctx.font = getFontString(isBoss ? 13 : 10, isBoss);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    drawText(ctx, name, uiCenterX, nameY);
    // 면역·약점 아이콘(보스) - 이름 오른쪽, 아이콘 18px 높이를 이름 아랫줄에 맞춘다.
    if (enemy.immune?.length || enemy.weak?.length) {
      this._skillFx.drawBossIcons(ctx, assets, enemy, uiCenterX + textWidth(ctx, name) / 2 + 3, nameY - 18);
    }
    ctx.restore();
  }

  // 스프라이트가 없는(로딩 실패) 적용 임시 표시: 이름 해시로 고른 색 원 + 이름 첫 글자
  // (docs/balance.md §4). x/y는 해당 도형의 좌상단이 아니라 중심(원래 _drawEnemies가
  // pos.y - shapeSize/2를 넘겨 중심을 맞춘다).
  _drawEnemyFallback(ctx, enemy, x, y, size, outline = null) {
    if (size <= 0) return;
    const label = enemy.name ?? enemy.type ?? '';
    const color = ENEMY_FALLBACK_PALETTE[hashLane(enemy.type ?? label, ENEMY_FALLBACK_PALETTE.length)];
    if (outline) {
      // 엘리트·보스 외곽 - 조금 큰 원을 뒤에(shadowBlur 없이).
      ctx.fillStyle = outline;
      ctx.beginPath();
      ctx.arc(x, y, size / 2 + Math.max(2, size * 0.06), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, size / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0d0a10';
    ctx.font = getFontString(Math.max(9, size * 0.5), true);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawText(ctx, label.slice(0, 1), x, y + 1);
  }

  // enemy/bar_normal·bar_elite·bar_boss(README "몬스터 HP 게이지") - 가로 3-slice, 2배로 그린다.
  // cx = 적 중심 x(치우치지 않게 가운데 정렬), bottomY = 바 아래쪽이 올 화면 y. 이미지가 없으면
  // 기존 사각형 폴백. 반환값 = 바 윗변 y(이름을 그 위에 이어 그리기 위해).
  _drawEnemyHealthBar(ctx, cx, bottomY, width, enemy, assets, isBoss = false) {
    const max = enemy.maxHealth || 1;
    const ratio = clamp((enemy.currentHealth ?? max) / max, 0, 1);
    const isElite = enemy.rank === 'elite';
    const framePath = isBoss ? 'enemy/bar_boss.png' : isElite ? 'enemy/bar_elite.png' : 'enemy/bar_normal.png';
    const frameState = getUi(assets, framePath);
    const frameMeta = getUiMeta(assets, framePath);
    const k = 2;

    if (uiReady(frameState) && frameMeta?.slice && frameMeta?.fill) {
      const w = snap(Math.max(width, frameState.img.width * k), k);
      const h = frameState.img.height * k;
      const x = cx - w / 2;
      const y = bottomY - h;
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      drawNine(ctx, frameState.img, frameMeta.slice, x, y, w, h, k);
      const { x: fx, y: fy, h: fh, padRight } = frameMeta.fill;
      const fillState = getUi(assets, isBoss ? 'gauges/fill_red.png' : 'enemy/fill_red.png');
      const fillW = Math.max(0, (w - fx * k - padRight * k) * ratio);
      if (uiReady(fillState) && fillW > 0) {
        drawImageSnapped(ctx, fillState.img, 0, 0, fillState.img.width, fillState.img.height, x + fx * k, y + fy * k, fillW, fh * k);
      }
      ctx.restore();
      return y;
    }

    const height = isBoss ? 7 : 4;
    const x = cx - width / 2;
    const y = bottomY - height;
    ctx.save();
    if (isBoss) {
      ctx.strokeStyle = '#0d0a10';
      ctx.lineWidth = 1;
      ctx.strokeRect(x - 0.5, y - 0.5, width + 1, height + 1);
    }
    ctx.fillStyle = '#2a2f3a';
    ctx.fillRect(x, y, width, height);
    ctx.fillStyle = ratio > 0.5 ? '#2ecc71' : ratio > 0.2 ? '#f1c40f' : '#e74c3c';
    ctx.fillRect(x, y, width * ratio, height);
    ctx.restore();
    return y;
  }

  // font/damage_{variant}(README의 drawDamage) - 쏜 탑 색(red/blue/yellow/green/purple)
  // 또는 성벽 피해(red)/기본(white), 북 버프 중 피해(crit 색, 크기는 평소 2배)에 쓴다. 진짜 치명타(3배)는 scale 3으로 - 지금 게임에 크리티컬
  // 판정 자체가 없어 호출되지 않는다 - 헬퍼만 준비해 둔다. 이미지가 없으면 기존 코드 텍스트로
  // 폴백한다.
  // area = 이 rect 안으로 x(좌우 여백 = 숫자 폭/2 + 2)와 윗변을 clamp(전투 영역 밖으로 안 잘리게).
  _drawFloatingNumber(ctx, x, y, text, t, color, assets, variant = 'white', scale = 2, area = null) {
    const floatY = y - DAMAGE_FLOAT_PX * t;
    const fontMeta = assets?.uiFont;
    const fontState = getUiFont(assets, variant);
    const fit = (cx, halfW) => (area ? Math.min(Math.max(cx, area.x + halfW + 2), area.x + area.width - halfW - 2) : cx);

    ctx.save();
    ctx.globalAlpha = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4; // 앞 60%는 또렷하게, 뒤 40%에서 사라진다
    if (fontMeta?.chars && uiReady(fontState)) {
      ctx.imageSmoothingEnabled = false;
      const k = scale;
      let w = 1;
      for (const c of text) w += fontMeta.widths[c] - 1;
      const top = Math.round(floatY - (fontMeta.cellH * k) / 2);
      drawDamage(ctx, fontState.img, fontMeta, text, fit(x, (w * k) / 2), area ? Math.max(top, Math.round(area.y)) : top, k);
    } else {
      ctx.fillStyle = color;
      ctx.font = getFontString(12);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      drawText(ctx, text, fit(x, textWidth(ctx, text) / 2), area ? Math.max(floatY, area.y + 6) : floatY);
    }
    ctx.restore();
  }

  // wallDamaged(피해 숫자+플래시)처럼 특정 적/탑 그리기
  // 루프에 속하지 않는 전역 이벤트 연출. towerAttack의 투사체는 _drawTowerProjectiles가
  // 공격 애니메이션 fireFrame 시점에 맞춰 별도로 그린다(이 메서드에서 다루지 않음).
  _drawEventOverlays(ctx, layout, battleState, assets) {
    const { wallBar } = layout;
    const events = battleState.events || [];

    for (const event of events) {
      if (event.type === 'wallDamaged') {
        const t = clamp(event.elapsedMs / event.durationMs, 0, 1);
        ctx.save();
        ctx.globalAlpha = (1 - t) * 0.5;
        ctx.fillStyle = '#ff0000';
        const g = this._wallGauge ?? wallBar; // HP 게이지 안쪽 칸에만(아이콘·틀 제외)
        const x0 = snapPx(g.x);
        const y0 = snapPx(g.y);
        ctx.fillRect(x0, y0, snapPx(g.x + g.width) - x0, snapPx(g.y + g.height) - y0);
        ctx.restore();
        this._drawFloatingNumber(
          ctx,
          wallBar.x + wallBar.width / 2,
          wallBar.y + wallBar.height + 12,
          `-${event.amount}`,
          t,
          '#ff6b6b',
          assets,
          'red'
        );
      }
    }
  }

}
