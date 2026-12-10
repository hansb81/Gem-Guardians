// 층 생성기. tools/gen_floors.py를 그대로 JS로 옮긴 것 - 같은 입력(balance/enemies/
// obstacles.json)에 같은 층 번호를 주면 항상 같은 결과가 나와야 한다(tests/floorGen.test.js가
// 1~100층을 config/floors.json과 deep-equal로 비교). 브라우저 API 사용 금지 - 데이터는
// 전부 인자로 받는다(로드는 src/game 쪽 책임).
import { createRng } from '../rng.js';

export function rnd(x) {
  return Math.floor(x + 0.5);
}

export function rdec(x, d) {
  const m = 10 ** d;
  return Math.floor(x * m + 0.5) / m;
}

function ramp(spec, f) {
  if (f < spec.from) return 0;
  let v = spec.start + spec.perFloor * (f - spec.from);
  v = Math.max(spec.min, Math.min(spec.max, v));
  if (spec.decimals != null) {
    const m = 10 ** spec.decimals;
    return Math.floor(v * m + 0.5) / m;
  }
  return rnd(v);
}

function scaling(B, f) {
  const s = B.scaling;
  return {
    hpMul: rdec(hpMulRaw(B, f), 4),
    wallDmgMul: rdec(wallDmgRaw(B, f), 4),
    speedMul: rdec(Math.min(s.speedCap, 1 + s.speedPerFloor * (f - 1)), 4),
    defAdd: Math.floor((f - 1) / s.defEvery),
    goldMul: rdec(s.goldGrowth ** (goldFloor(B, f) - 1), 4),
  };
}

// 골드 배율에 쓰는 층: economy.goldGrowthStopFloor(null = 꺼짐)가 있으면 그 층에서 멈춘다(환생, docs/rebirth.md 7장).
function goldFloor(B, f) {
  const stop = B.economy?.goldGrowthStopFloor;
  return stop != null && f > stop ? stop : f;
}

// 적 HP 층 배율(반올림 전, 일반·엘리트·보스 공통). 200층까지 hpGrowth^(f-1), 201층부터는 200층 누적에 scaling.hpGrowthAfter200(없으면 hpGrowth)을 층마다 곱한다(v13-9b).
export function hpMulRaw(B, f) {
  const g = B.scaling.hpGrowth;
  const g2 = B.scaling.hpGrowthAfter200 ?? g;
  if (f <= 2 * BOSS_CYCLE_FLOORS || g2 === g) return g ** (f - 1); // 같으면 예전 식 그대로(부동소수 차이 없게)
  return g ** (2 * BOSS_CYCLE_FLOORS - 1) * g2 ** (f - 2 * BOSS_CYCLE_FLOORS);
}

// 적 성벽 피해 층 배율(반올림 전). 100층까지 wallDmgGrowth^(f-1), 101층부터는 100층 누적에 wall.dmgGrowthAfter100(없으면 wallDmgGrowth)을 층마다 곱한다(v13-5).
// 201층부터는 200층 누적에 wall.dmgGrowthAfter200(없으면 dmgGrowthAfter100)을 곱한다(v13-9). 1~200층은 이 키와 무관.
export function wallDmgRaw(B, f) {
  const g = B.scaling.wallDmgGrowth;
  const g2 = B.wall.dmgGrowthAfter100 ?? g;
  const g3 = B.wall.dmgGrowthAfter200 ?? g2;
  if (f > 2 * BOSS_CYCLE_FLOORS && g3 !== g2) return wallDmgRaw(B, 2 * BOSS_CYCLE_FLOORS) * g3 ** (f - 2 * BOSS_CYCLE_FLOORS);
  if (f <= BOSS_CYCLE_FLOORS || g2 === g) return g ** (f - 1); // 같으면 예전 식 그대로(부동소수 차이 없게)
  return g ** (BOSS_CYCLE_FLOORS - 1) * g2 ** (f - BOSS_CYCLE_FLOORS);
}

function wallHp(B, f) {
  const w = B.wall;
  return rnd(w.baseHp * (1 + w.hpGrowthPerFloor * (f - 1)));
}

function pickWeighted(rng, items) {
  const total = items.reduce((sum, [, w]) => sum + w, 0);
  let r = rng() * total;
  for (const [k, w] of items) {
    r -= w;
    if (r < 0) return k;
  }
  return items[items.length - 1][0];
}

// 보스 HP 층 배율(floorShape.bossMul). 그 층 키가 있으면 그 값. 101층부터 키가 없으면 보스 순서가 10층마다 같은 자리로
// 다시 돌므로 1~100층의 같은 자리 값(((f-1) % 100) + 1) x cycleMul, 그 키도 없으면 1.0 x cycleMul. 1~100층에서 키가 없으면 1.0.
// softWallAdd(v13-sw 소프트 벽)는 1~100층에서만 더한다 - 101층 이후 같은 자리 규칙은 hpMulByFloor만 쓴다.
// cycleMulByBand(v13-9): 키 = 100층 구간 시작 층(201·301·...). 층보다 작거나 같은 가장 큰 키의 값을 cycleMul 대신 쓴다
// (마지막 키 뒤 구간도 그 값 유지). 그런 키가 없으면(101-200층 등) cycleMul.
const BOSS_CYCLE_FLOORS = 100; // floors.json 범위 = 보스 10종 x 10층 한 바퀴
export function bossHpMulAt(B, f) {
  const m = B.floorShape.bossMul;
  const t = m.hpMulByFloor ?? {};
  if (f <= BOSS_CYCLE_FLOORS) return (t[f] ?? 1) + (m.softWallAdd?.[f] ?? 0);
  if (t[f] != null) return t[f];
  return (t[((f - 1) % BOSS_CYCLE_FLOORS) + 1] ?? 1) * (bandMul(m.cycleMulByBand, f) ?? m.cycleMul ?? 1);
}

// 층 f 이하인 가장 큰 숫자 키의 값(_doc 등 숫자 아닌 키는 무시), 없으면 undefined.
function bandMul(byBand, f) {
  let best = 0;
  for (const k in byBand) if (+k <= f && +k > best) best = +k;
  return best ? byBand[best] : undefined;
}

// 몬스터 id -> 역할 스탯 + 몬스터 자체 덮어쓰기(hp/def/travelTime/wallDmg/gold/threat/weight/unlockFloor).
function monsters(E) {
  const out = {};
  const OWN_KEYS = ['hp', 'def', 'travelTime', 'wallDmg', 'gold', 'threat', 'weight', 'unlockFloor'];
  for (const [mid, m] of Object.entries(E.monsters)) {
    const d = { ...(E.roles[m.role] ?? {}) };
    for (const k of OWN_KEYS) if (m[k] !== undefined) d[k] = m[k];
    d.role = m.role;
    out[mid] = d;
  }
  return out;
}

function chapterOf(E, f) {
  const ch = E.chapters;
  return ch[Math.floor((f - 1) / 10) % ch.length];
}

// 몬스터 -> 처음 등장하는 층(지역 1회전 안에서). chapters[].pool 순서대로.
function firstSeen(E) {
  const M = monsters(E);
  const seen = {};
  for (const c of E.chapters) {
    for (const mid of c.pool) {
      const f0 = Math.max(c.from, M[mid].unlockFloor);
      if (f0 < c.from + 10 && (seen[mid] === undefined || f0 < seen[mid])) seen[mid] = f0;
    }
  }
  return seen;
}

// 층 f의 구성(적·방해요소 등장 수)을 생성한다. 웨이브 구분 없이 층 전체가 spawns 한 줄이다
// (spawnInterval초마다 1마리, 전부 처치하면 클리어). 1~100층은 game/loadBalanceData가 읽은
// config/floors.json 결과를 그대로 쓰므로, 보통은 getFloor()를 통해서만 호출된다(101층부터는
// 매번 이 함수로 즉석 생성).
// seed = 경쟁 모드 주간 시드(없으면 층 번호만 - 일반 모드·floors.json과 같은 결과).
export function genFloor(B, E, O, f, seed = 0) {
  const rng = createRng(seed ? (Math.imul(f, 7919) ^ seed) >>> 0 : f * 7919);
  const fs = B.floorShape;
  const types = monsters(E);
  const chap = chapterOf(E, f);
  const unlocked = chap.pool.filter((k) => types[k].unlockFloor <= f).map((k) => [k, types[k].weight]);
  const fsMap = firstSeen(E);
  const newTypes = chap.pool.filter((k) => fsMap[k] === f);

  const tb = fs.threatBudget;
  const budget = Math.min(tb.max, tb.base + tb.perFloor * (f - 1));
  const isBoss = f % fs.bossEvery === 0;
  const isElite = f % fs.eliteEvery.mod === fs.eliteEvery.rem;

  let wb = budget;
  if (isElite) wb *= fs.eliteFloorBudgetMul;
  if (isBoss) wb = wb * fs.bossEscortRatio;

  const units = [];
  let spent = 0;
  for (const nt of newTypes.slice(0, 2)) {
    for (let i = 0; i < 2; i++) {
      units.push(nt);
      spent += types[nt].threat;
    }
  }
  while (spent < wb - 0.25 || units.length === 0) {
    const room = wb - spent + 0.5;
    let cand = unlocked.filter(([k]) => types[k].threat <= room);
    if (cand.length === 0) {
      cand = [unlocked.reduce((min, kw) => (types[kw[0]].threat < types[min[0]].threat ? kw : min))];
    }
    const u = pickWeighted(rng, cand);
    units.push(u);
    spent += types[u].threat;
  }

  // Fisher-Yates(결정적 rng).
  for (let i = units.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [units[i], units[j]] = [units[j], units[i]];
  }

  let eliteN = 0;
  if (isElite) eliteN = f < 55 ? 1 : 2;
  const ec = fs.eliteChanceFrom50;
  if (f >= ec.from && !(isBoss || isElite) && rng() < ec.chancePerFloor) eliteN += 1;

  const emul = fs.eliteMul.hp;
  for (let i = 0; i < eliteN; i++) {
    const idx = units.length - 1 - i * 2;
    if (idx < 0) break;
    const base = units[idx];
    units[idx] = `${base}@elite`;
    let extra = types[base].threat * (emul - 1);
    while (extra > 0.25) {
      const j = units.findIndex((u) => !u.includes('@'));
      if (j === -1 || units.length <= 2) break;
      extra -= types[units[j]].threat;
      units.splice(j, 1);
    }
  }

  if (isBoss) units.push(`${chap.boss}@boss`);

  const interval = Math.max(fs.spawnInterval.min, fs.spawnInterval.base + fs.spawnInterval.perFloor * (f - 1));
  const spawnInterval = rdec(interval, 3);

  // 무리(pack): 뒤쪽의 같은 몬스터를 당겨와 붙인다(구성은 그대로, 순서와 등장 시각만 바뀜).
  const pk = fs.pack;
  const spawnAt = [];
  let t = 0;
  for (let i = 0; i < units.length; ) {
    let n = 1;
    if (pk && f >= pk.fromFloor && !units[i].includes('@') && pk.roles.includes(types[units[i]].role) && rng() < pk.chance) {
      const want = pk.size[0] + Math.floor(rng() * (pk.size[1] - pk.size[0] + 1));
      for (let j = i + 1; j < units.length && n < want; j++) {
        if (units[j] === units[i]) {
          units.splice(i + n, 0, units.splice(j, 1)[0]);
          n++;
        }
      }
    }
    for (let k = 0; k < n; k++) {
      spawnAt.push(rdec(t, 3));
      t += k < n - 1 ? pk.gap : n > 1 ? spawnInterval * n * pk.afterMul : spawnInterval;
    }
    i += n;
  }

  const S = O.schedule;
  const obstacles = {};
  const cInit = ramp(S.crate.initial, f);
  const cEvery = ramp(S.crate.everyMoves, f);
  if (cInit || cEvery) obstacles.crate = { initial: cInit, everyMoves: cEvery, maxAlive: cInit + S.crate.maxAliveExtra };
  const sInit = ramp(S.stone.initial, f);
  const sEvery = ramp(S.stone.everyMoves, f);
  if (sInit || sEvery) obstacles.stone = { initial: sInit, everyMoves: sEvery, maxAlive: sInit + S.stone.maxAliveExtra };
  const tbEvery = ramp(S.timeBomb.everyMoves, f);
  if (tbEvery) {
    let timer = ramp(S.timeBomb.timer, f);
    if (isBoss) timer = Math.max(4, timer + S.bossOverride['timeBomb.timer']);
    obstacles.timeBomb = {
      initial: 0,
      everyMoves: tbEvery,
      maxAlive: ramp(S.timeBomb.maxAlive, f),
      timer,
      wallDamagePct: ramp(S.timeBomb.wallDamagePct, f),
    };
  }
  const cap = O.boardCap;
  let occ = Object.entries(obstacles).reduce((sum, [k, o]) => (O.types[k].layer === 'occupant' ? sum + o.initial : sum), 0);
  while (occ > cap) {
    for (const k of ['crate', 'stone']) {
      if (obstacles[k] && obstacles[k].initial > 0 && occ > cap) {
        obstacles[k].initial -= 1;
        occ -= 1;
      }
    }
  }

  const tag = isBoss ? 'boss' : isElite ? 'elite' : 'normal';
  return {
    floor: f,
    tag,
    chapter: chap.name,
    wallHp: wallHp(B, f),
    scaling: scaling(B, f),
    spawnInterval,
    totalEnemies: units.length,
    spawns: units,
    spawnAt,
    obstacles,
  };
}

// 1~100층은 floorsData(config/floors.json)에서 그대로, 101층부터는 genFloor로 즉석 생성.
export function getFloor(B, E, O, floorsData, f) {
  const cached = floorsData?.floors?.[f - 1];
  if (cached && cached.floor === f) return cached;
  return genFloor(B, E, O, f);
}

// "goblin" / "orc_warrior@elite" / "troll@boss" 같은 소환 문자열 -> 최종 스탯
// (tools/gen_floors.py의 unit_stats와 같은 결과). 보스는 종류와 상관없이 bossMul만 쓴다
// (방어는 층 방어 추가 + bossMul.def, 몬스터 자체 방어는 쓰지 않음).
export function unitStats(B, E, floor, spawn) {
  const at = spawn.indexOf('@');
  const type = at === -1 ? spawn : spawn.slice(0, at);
  const rank = at === -1 ? '' : spawn.slice(at + 1);
  const t = monsters(E)[type];
  const sc = floor.scaling;

  if (rank === 'boss') {
    const mul = B.floorShape.bossMul;
    return {
      type,
      rank: 'boss',
      hp: rnd(mul.hpBase * sc.hpMul * bossHpMulAt(B, floor.floor) * (B.scaling.enemyHpMul ?? 1)),
      def: sc.defAdd + mul.def,
      speed: (1 / mul.travelTime) * sc.speedMul,
      wallDmg: rnd(mul.wallDmgBase * sc.wallDmgMul),
      gold: rnd(mul.goldBase * sc.goldMul),
    };
  }

  const mul = rank === 'elite' ? B.floorShape.eliteMul : { hp: 1, wallDmg: 1, def: 0, speed: 1, gold: 1 };
  return {
    type,
    rank: rank || 'normal',
    hp: rnd(t.hp * sc.hpMul * mul.hp * (B.scaling.enemyHpMul ?? 1)),
    def: t.def + sc.defAdd + mul.def,
    speed: (1 / t.travelTime) * sc.speedMul * mul.speed,
    wallDmg: rnd(t.wallDmg * sc.wallDmgMul * mul.wallDmg),
    gold: rnd(t.gold * sc.goldMul * mul.gold),
  };
}

// floor.spawns의 소환 문자열을 전투가 바로 쓸 수 있는 스탯 객체로 바꾼다(이름/애니메이션 같은
// 표시용 필드도 enemies.json에서 붙인다) - BattleState는 이 결과만 받고 balance/enemies.json을
// 모른다(src/battle은 core를 import하지 않으므로 이 변환은 항상 game 쪽에서 끝내둔다).
export function resolveFloorSpawns(B, E, floor) {
  return floor.spawns.map((s) => {
    const stat = unitStats(B, E, floor, s);
    const m = E.monsters[stat.type];
    // 색 면역·약점·넉백 면역(docs/skills.md 3장) - 지금은 보스만 데이터가 있고 나머지는 기본값.
    return { ...stat, name: m.name, anim: m.anim, immune: m.immune ?? [], weak: m.weak ?? [], knockbackImmune: !!m.knockbackImmune };
  });
}
