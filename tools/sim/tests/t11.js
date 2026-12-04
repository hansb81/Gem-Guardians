// T11(요청서의 "T9", 레포 T9는 아이템 쓸모라 번호만 다름). 업적 도달 시점(docs/missions.md v1.2, docs/simulation.md T11).
// 1) T4 진행(even, 아이템 boss 정책)을 --floors 끝(300)까지 돌리며 도전마다(재도전·반복 사냥 포함) 업적 카운터를 쌓는다.
// 2) 플레이 분 -> 날짜(하루 20/45/90분). 3) 경쟁 웨이브 = T8 판(석상 Lv20 고정 키트) 도달 비율, 시즌 참가·상자 누적은 날짜로 바로.
// 4) 주별 무과금 다이아 vs 패스, 5) 기존 유저 업데이트 날 받는 양(core achStats·claimableAch 그대로).
// 실행: node tools/sim/run.js --test=t11 --player=normal,slow --seeds=3 --floors=1-300
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { runOneProgression, median } from './t4.js';
import { runComp, compConfig } from './t8.js';
import { mdTable, todayTag } from '../report.js';
import { emptyAch, achStats, claimableAch } from '../../../src/core/missions/missions.js';

const MISSIONS = JSON.parse(readFileSync(new URL('../../../config/missions.json', import.meta.url), 'utf8'));
const PROFILES = [['라이트', 20], ['보통', 45], ['헤비', 90]]; // 하루 플레이 분
const YEAR = 365;
const WEEKS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 26, 52];
const ATT = [95, 125]; // 주당 출석 다이아(연속 보너스 없음 ~ 있음, config/attendance.json)
const WCHEST = 40; // 주간 상자 다이아
const PASS = [70, 74]; // 패스 하루 다이아
const FLAG_PCT = 35;
const COMP_SEEDS = 30;
const COMP_RUNS_PER_WEEK = 3; // 주간 임무 w_boss(경쟁 열림) = 경쟁 3판
const SLOW_OK = new Set(['floor_300', 'guard_one_140', 'comp_wave_25']); // 맨 위 단계는 1년+여도 "너무 느림" 표시 안 함
const OFF_SIM = new Set(['compBestWave', 'compWeeks', 'dChests', 'wChests']); // 시뮬 진행 밖(날짜로 바로)
const MAX_STATS = new Set(['bestFloor', 'guardMaxLevel', 'guardMinLevel', 'spirits', 'chainBest', 'comboKinds', 'storySeen']); // 늘려 잡지 않는 값

const sum = (o) => Object.values(o ?? {}).reduce((a, v) => a + v, 0);
const valueOf = (st, path) => path.split('.').reduce((o, k) => o?.[k], st) ?? 0;
const dayOf = (min, perDay, mul = 1) => (Number.isFinite(min) ? Math.floor((min * mul) / perDay) + 1 : Infinity);

// 시드 하나: 업적 단계 id -> 처음 이룬 플레이 분(est = 시뮬 끝 뒤 늘려 잡음).
function timeline(env, player, seed, openFloor) {
  const st = { bestFloor: 0, bossKills: 0, guardMaxLevel: 1, guardMinLevel: 1, spirits: 0, kills: 0, elites: 0, noDmg: 0, skills: 0, items: 0, chainBest: 0, sp: {}, combo: {}, comboKinds: 0 };
  const steps = MISSIONS.achievements.filter((l) => !OFF_SIM.has(l.stat)).flatMap((line) => line.steps.map((step) => ({ line, step })));
  const reach = {};
  const snaps = []; // [분, 카운터 값들] - 시뮬 끝 뒤 늘려 잡는 기울기용
  const saves = {}; // 100·200층을 깬 뒤 첫 도전의 석상·정령(기존 유저 세이브)
  let endMin = 0;
  let compOpenMinutes = Infinity; // 경쟁 모드가 열린 분(깬 층 openFloor)
  const reached = (line, step) => (line.stat === 'storySeen' ? (step.target === 'opening' ? true : st.bestFloor >= 100) : valueOf(st, line.stat) >= step.target);
  runOneProgression(env, player, 'even', seed, {
    itemPolicy: 'boss',
    onAttempt: ({ floor, bestCleared, result: r, cumSec, towerLevels, spirits }) => {
      const cleared = r.status === 'cleared';
      if (cleared && floor > st.bestFloor) st.bestFloor = floor;
      st.bossKills += r.bossKills;
      st.guardMaxLevel = Math.max(...towerLevels);
      st.guardMinLevel = Math.min(...towerLevels);
      st.spirits = spirits;
      st.kills += r.killedCount;
      st.elites += r.eliteKills; // 게임: 엘리트 적 처치(보스 제외)
      if (cleared && !r.wallHit && floor >= bestCleared - 20) st.noDmg++;
      st.skills += sum(r.skillCasts);
      st.items += sum(r.itemsUsed);
      st.chainBest = Math.max(st.chainBest, r.stats.maxCascadeIndex);
      for (const [k, n] of Object.entries(r.stats.specialsByKind)) st.sp[k] = (st.sp[k] ?? 0) + n;
      for (const [k, n] of Object.entries(r.stats.combosByKind)) st.combo[k] = (st.combo[k] ?? 0) + n;
      st.comboKinds = Object.values(st.combo).filter((v) => v > 0).length;
      endMin = cumSec / 60;
      if (st.bestFloor >= openFloor && compOpenMinutes === Infinity) compOpenMinutes = endMin;
      for (const { line, step } of steps) if (!(step.id in reach) && reached(line, step)) reach[step.id] = { min: endMin };
      // 299 = 300층 첫 도전(도착) 때 석상
      for (const f of [100, 200, 299]) if (!saves[f] && bestCleared >= f) saves[f] = { towerLevels: towerLevels.slice(), spirits, min: endMin };
      snaps.push([endMin, steps.map(({ line }) => valueOf(st, line.stat))]);
    },
  });
  // 시뮬 끝(300층 또는 벽)까지 못 이룬 누적 카운터 = 마지막 20% 시간의 기울기로 늘려 잡는다(같은 방식으로 계속 논다고 봄).
  const at80 = snaps.find(([m]) => m >= endMin * 0.8) ?? snaps[0];
  steps.forEach(({ line, step }, i) => {
    if (step.id in reach || MAX_STATS.has(line.stat) || !at80) return;
    const v = valueOf(st, line.stat);
    const rate = (v - at80[1][i]) / Math.max(1e-9, endMin - at80[0]);
    reach[step.id] = rate > 0 ? { min: endMin + (step.target - v) / rate, est: true } : { min: Infinity };
  });
  // 엘리트 처치 수를 봇 분 m에서(시뮬 끝 뒤는 같은 기울기) - 목표 제안용
  const ei = steps.findIndex(({ line }) => line.stat === 'elites');
  const elitesAt = (m) => {
    const s = snaps.find(([t]) => t >= m);
    if (s) return s[1][ei];
    const rate = (st.elites - at80[1][ei]) / Math.max(1e-9, endMin - at80[0]);
    return st.elites + rate * (m - endMin);
  };
  return { reach, endMin, bestFloor: st.bestFloor, saves, compOpenMinutes, elitesAt };
}

export async function run(env) {
  const compCfg = compConfig();
  const MUL = env.configs.sim.realTimeMul ?? 1; // 봇 분 x MUL = 실제 분
  const WAVES = MISSIONS.achievements.find((l) => l.stat === 'compBestWave').steps.map((s) => s.target).filter((t) => t > 1);
  const openFloor = (compCfg.unlockBestFloor ?? 20) - 1; // bestFloor(다음 층) >= unlockBestFloor = 깬 층 19
  const steps = MISSIONS.achievements.flatMap((line) => line.steps.map((step, i) => ({ line, step, i })));
  const out = { md: [], csv: [], comp: [] };
  const date = todayTag();
  out.md.push(`# 업적 도달 시점 T11 (${date})\n\n- 진행: T4 even, 아이템 boss 정책, 1-${env.floorsRange.to}층, 시드 1..${env.seeds}(중앙값), 플레이어 ${env.players.join(', ')}\n- 경쟁: T8 판 석상 Lv${compCfg.towerLevel} 키트 ${JSON.stringify(compCfg.kit)}, 시드 ${COMP_SEEDS}, 주 ${COMP_RUNS_PER_WEEK}판(주간 임무)\n- 하루 플레이: ${PROFILES.map(([n, m]) => `${n} ${m}분`).join(' · ')}. 날짜 = 봇 전투 시간 누적 x realTimeMul ${MUL} / 하루 분 + 1. 봇 조합 찾기(--comboseek) ${env.comboSeek ? 'on' : 'off'}. ~ = 시뮬 끝(${env.floorsRange.to}층·벽) 뒤 마지막 20% 기울기로 늘려 잡은 값\n`);

  for (const player of env.players) {
    // 경쟁 웨이브 도달 비율(표 3)
    const comp = Array.from({ length: COMP_SEEDS }, (_, s) => runComp(env, compCfg, player, s));
    const pWave = Object.fromEntries([1, ...WAVES].map((w) => [w, comp.filter((r) => r.wave >= w).length / COMP_SEEDS]));
    out.comp.push([player, ...WAVES.map((w) => `${Math.round(pWave[w] * 100)}%`), median(comp.map((r) => r.wave))]);
    console.log(`T11 ${player} 경쟁 웨이브`, WAVES.map((w) => `${w}:${pWave[w]}`).join(' '));

    const runs = Array.from({ length: env.seeds }, (_, s) => {
      const t = timeline(env, player, s + 1, openFloor);
      console.log(`T11 ${player} 시드 ${s + 1}: ${t.bestFloor}층, ${(t.endMin / 60).toFixed(1)}시간`);
      return t;
    });
    const minOf = (id) => {
      const ms = runs.map((r) => r.reach[id]?.min ?? Infinity);
      return { min: median(ms), est: runs.some((r) => r.reach[id]?.est) };
    };
    const compOpenMin = median(runs.map((r) => r.compOpenMinutes));

    // 단계마다 프로필별 날짜
    const rows = [];
    for (const { line, step, i } of steps) {
      const days = {};
      let est = false;
      for (const [name, perDay] of PROFILES) {
        let d;
        if (line.stat === 'dChests') d = step.target;
        else if (line.stat === 'wChests') d = 7 * step.target;
        else if (line.stat === 'compWeeks' || line.stat === 'compBestWave') {
          const open = dayOf(compOpenMin, perDay, MUL);
          if (line.stat === 'compWeeks') d = open + 7 * (step.target - 1);
          else {
            const p = pWave[step.target] ?? 0;
            const tries = p >= 0.5 ? 1 : p > 0 ? Math.ceil(Math.log(0.5) / Math.log(1 - p)) : Infinity;
            d = open + 7 * Math.floor((tries - 1) / COMP_RUNS_PER_WEEK);
          }
        } else {
          const m = minOf(step.id);
          est = m.est;
          d = dayOf(m.min, perDay, MUL);
        }
        days[name] = d;
      }
      const fast = i >= 2 && days['보통'] <= 7;
      const slow = !(days['보통'] <= YEAR) && !SLOW_OK.has(step.id);
      rows.push({ line, step, i, days, est, fast, slow });
    }
    const show = (d, est) => (!Number.isFinite(d) ? '미도달' : d > YEAR ? '1년+' : `${est ? '~' : ''}${d}`);
    const bundleText = (b) => [b.diamonds && `다이아 ${b.diamonds}`, b.spiritStones && `정령석 ${b.spiritStones}`, ...Object.entries(b.items ?? {}).map(([k, n]) => `${k} ${n}`)].filter(Boolean).join(' + ');
    // 엘리트 처치 목표 제안: 보통 프로필 7일 · 30일 · 110일에 쌓인 실제 처치 수(10 단위 반올림)
    const normalDay = PROFILES.find(([n]) => n === '보통')[1];
    const eliteAt = (day) => median(runs.map((r) => r.elitesAt((day * normalDay) / MUL)));
    const r10 = (v) => Math.max(10, Math.round(v / 10) * 10);
    out.md.push(`## ${player}\n\n- 엘리트 처치 목표 제안(보통 ${normalDay}분, 7일 · 30일 · 100일 · 120일 처치 수): ${[7, 30, 100, 120].map((d) => `${d}일 ${Math.round(eliteAt(d))}`).join(' · ')} -> **${r10(eliteAt(7))} · ${r10(eliteAt(30))} · ${r10(eliteAt(110))}**\n- 300층 도착 때 석상 최고 Lv(시드별): ${runs.map((r) => (r.saves[299] ? Math.max(...r.saves[299].towerLevels) : '못 닿음')).join(' · ')}\n\n### 표 1. 업적 100단계 도달 일 (1일차부터)\n` + mdTable(['업적 단계', '목표', '보상', ...PROFILES.map(([n]) => n), '표시'],
      rows.map((r) => [r.step.id, r.step.target, bundleText(r.step.bundle), ...PROFILES.map(([n]) => show(r.days[n], r.est)), [r.fast && '너무 빠름', r.slow && '너무 느림', r.line.stat === 'wChests' && `격주 ${14 * r.step.target}일`].filter(Boolean).join(', ')])));
    for (const r of rows) out.csv.push({ player, id: r.step.id, line: r.line.line, target: r.step.target, diamonds: r.step.bundle.diamonds ?? 0, spiritStones: r.step.bundle.spiritStones ?? 0, ...Object.fromEntries(PROFILES.map(([n]) => [`day_${n}`, Number.isFinite(r.days[n]) ? r.days[n] : ''])), est: r.est ? 1 : 0, fast: r.fast ? 1 : 0, slow: r.slow ? 1 : 0 });

    // 표 2. 주별 무과금 다이아
    const t2 = [];
    for (const w of WEEKS) {
      const cells = [w];
      for (const [name] of PROFILES) {
        const inWeek = (r) => Math.ceil(r.days[name] / 7) === w;
        const upTo = (r) => Math.ceil(r.days[name] / 7) <= w;
        const ach = rows.filter((r) => Number.isFinite(r.days[name]) && r.days[name] <= YEAR && inWeek(r)).reduce((a, r) => a + (r.step.bundle.diamonds ?? 0), 0);
        const cum = rows.filter((r) => Number.isFinite(r.days[name]) && r.days[name] <= YEAR && upTo(r)).reduce((a, r) => a + (r.step.bundle.diamonds ?? 0), 0);
        const lo = ((ATT[0] + WCHEST + ach) / 7 / PASS[1]) * 100;
        const hi = ((ATT[1] + WCHEST + ach) / 7 / PASS[0]) * 100;
        cells.push(ach, cum, `${((ATT[0] + WCHEST + ach) / 7).toFixed(1)}~${((ATT[1] + WCHEST + ach) / 7).toFixed(1)}`, `${lo.toFixed(0)}~${hi.toFixed(0)}%${hi > FLAG_PCT ? ' ⚠' : ''}`);
      }
      t2.push(cells);
    }
    out.md.push(`### 표 2. 주별 무과금 다이아 (그 주 업적 + 출석 ${ATT.join('~')} + 주간 상자 ${WCHEST}) / 7 vs 패스 하루 ${PASS.join('~')}. ⚠ = ${FLAG_PCT}% 넘을 수 있음\n` +
      mdTable(['주', ...PROFILES.flatMap(([n]) => [`${n} 업적`, `${n} 누적`, `${n} /일`, `${n} 패스 대비`])], t2));

    // 표 4. 기존 유저 업데이트 날(세이브에서 바로 소급되는 것만, 누적 카운터는 0)
    const t4 = [];
    for (const f of [100, 200]) {
      const sv = runs.map((r) => r.saves[f]).filter(Boolean);
      if (!sv.length) {
        t4.push([`${f}층`, '시뮬이 못 닿음', '', '', '', '']);
        continue;
      }
      const s = sv[Math.floor((sv.length - 1) / 2)];
      const ach = emptyAch();
      const ids = claimableAch(MISSIONS, ach, achStats({ bestFloor: f + 1, towerLevels: s.towerLevels, spirits: Object.fromEntries(Array.from({ length: s.spirits }, (_, i) => [`s${i}`, {}])), storySeen: ['opening', 'ending'], compBestWave: 0 }, ach));
      const got = ids.map((id) => steps.find((x) => x.step.id === id).step.bundle);
      const avgLv = s.towerLevels.reduce((a, v) => a + v, 0) / s.towerLevels.length;
      t4.push([`${f}층`, `${avgLv.toFixed(0)} (${Math.min(...s.towerLevels)}~${Math.max(...s.towerLevels)})`, s.spirits, got.reduce((a, b) => a + (b.diamonds ?? 0), 0), got.reduce((a, b) => a + (b.spiritStones ?? 0), 0), ids.join(' ')]);
    }
    out.md.push(`### 표 4. 기존 유저 업데이트 날 바로 받는 양 (최고 층·석상·정령·스토리 소급, 누적 카운터는 0부터, 경쟁 기록 0)\n` +
      mdTable(['세이브', '석상 평균 Lv (최저~최고)', '정령 종', '다이아', '정령석', '받는 단계'], t4));
  }
  out.md.splice(1, 0, `### 표 3. 경쟁 웨이브 도달 비율 (T8, 시드 ${COMP_SEEDS})\n` + mdTable(['플레이어', ...WAVES.map((w) => `웨이브 ${w}`), '중앙 웨이브'], out.comp));
  const dir = env.reportDir;
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `ach_timeline_${date}.md`), out.md.join('\n\n') + '\n', 'utf8');
  return { csvRows: [], extraCsv: { ach_timeline: out.csv }, summaryMd: `## T11 업적 도달 시점\n- 결과: ach_timeline_${date}.md / .csv`, outOfRange: [] };
}
