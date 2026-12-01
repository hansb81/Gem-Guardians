// 홍보 영상 30초(세로 1080x1920, 30fps) - S1~S9 컷. tools/store_video.mjs와 같은 방식(가짜 시계로 한 프레임씩 찍고 ffmpeg로 합침)에
// 게임이 낸 효과음을 시각까지 기록해 BGM과 섞는다.
// 사용: npx vite --port 5199 를 띄운 뒤 node tools/store_video_cuts.mjs [baseUrl] [--only S1,S5] [--edit]
//   --only = 그 컷만 다시 찍고 나머지는 지난 촬영분을 쓴다, --edit = 촬영 없이 편집만, --en = 지난 촬영분에 자막만 영어로(promo_30s_en_...)
// 결과: store/video/promo_30s_1080x1920.mp4, store/video/cuts/S?.mp4(자막 없는 원본 컷, 효과음만)
// shortcut: store_video.mjs·store_video_boss.mjs와 브라우저 여는 부분이 겹친다 - 셋을 함께 고칠 일이 생기면 공용 모듈로 뺀다.
import { chromium } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const base = argv.find((a) => a.startsWith('http')) ?? 'http://localhost:5199/';
const en = argv.includes('--en');
const only = argv.includes('--edit') || en ? [] : argv.includes('--only') ? argv[argv.indexOf('--only') + 1].split(',') : null;
const want = (id) => only == null || only.includes(id);
const TMP = join(tmpdir(), 'gg-store-video-cuts');
const OUT_DIR = 'store/video';
const CUT_DIR = `${OUT_DIR}/cuts`;
const OUT = `${OUT_DIR}/promo_30s_${en ? 'en_' : ''}1080x1920.mp4`;
const FPS = 30;
const RATE = 48000;
mkdirSync(TMP, { recursive: true });
mkdirSync(CUT_DIR, { recursive: true });

// 편집표: [촬영본, 시작초, 길이초] 조각들. 합계 30초.
const EDIT = [
  { id: 'S1', caption: '무너지기 직전, 단 한 수로 역전!', en: 'One move can turn the tide!', parts: [['S1', 0.2, 2]] },
  { id: 'S2', caption: '보석을 맞추면 수호자가 공격!', en: 'Match gems, unleash magic!', parts: [['S2', 0.2, 4]] },
  { id: 'S3', caption: '다섯 수호자, 다섯 가지 마법', en: 'Five guardians, five spells', parts: [['S3', 0.2, 3]] },
  { id: 'S4', caption: '몰려오는 적에게서 성벽을 지켜라', en: 'Hold the wall!', parts: [['S4', 0.3, 3]] },
  { id: 'S5', caption: '특수 보석을 합쳐 화면을 쓸어버려!', en: 'Combine gems, wipe them out!', parts: [['S5', 0.2, 5]] },
  { id: 'S6', caption: '10층마다 기다리는 거대 보스', en: 'A giant boss every 10 floors', parts: [['S6a', 0.2, 1.2], ['S6b', 1.1, 2.8]] },
  { id: 'S7', caption: '수호자를 키워 더 강하게', en: 'Level up your guardians', top: true, parts: [['S7', 0.35, 3]] },
  { id: 'S8', caption: '내려갈수록 달라지는 지하 세계', en: 'Explore ever-darker depths', parts: [['S8a', 0.3, 1], ['S8b', 0.3, 1], ['S8c', 0.3, 1]] },
  { id: 'S9', caption: '지금 수호자가 되세요', en: 'Become a guardian today', end: true, parts: [['S9', 0.5, 3]] },
];

function ffmpegPath() {
  try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return 'ffmpeg'; } catch {}
  return execFileSync('python', ['-c', 'import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())']).toString().trim();
}
const FF = ffmpegPath();
const ff = (args) => execFileSync(FF, ['-y', '-loglevel', 'error', ...args], { stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1 << 28 });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch();

async function open({ enter = true } = {}) {
  const page = await browser.newPage({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2 });
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  await page.clock.install();
  await page.route(/supabase\.co/, (r) => r.abort()); // 운영 서버에 손님 계정을 만들지 않는다
  await page.goto(`${base}?dev=1`);
  await page.waitForFunction(() => window.__gg, null, { timeout: 60000 });
  await page.addStyleTag({ content: 'body > div:not(#banner-slot), body > button { display: none !important; }' });
  await page.waitForFunction(() => window.__gg.titleScreen.tapReady, null, { timeout: 60000 });
  await page.evaluate(async () => {
    const g = window.__gg;
    g.playerState.tutorial = { ...g.playerState.tutorial, done: true };
    g.playerState.gold = 128450;
    g.playerState.diamonds = 1250;
    const { findMatches } = await import('/src/core/match.js');
    const { findAnyValidMove } = await import('/src/core/moves.js');
    const { audio } = await import('/src/audio/AudioManager.js');
    const { GEM_TYPES } = await import('/src/config/gems.js');
    const { createRng } = await import('/src/core/rng.js');
    // 소리는 재생하지 않고 시각과 파일만 기록한다(나중에 ffmpeg로 섞는다).
    g.sfx = [];
    audio._start = (key, cfg, step, delayMs, volume) => {
      const file = cfg.files?.[Math.min(cfg.files.length, Math.max(1, Math.floor(step) || 1)) - 1];
      if (file) g.sfx.push({ t: Date.now() + delayMs, file, vol: (cfg.volume ?? 1) * volume, step });
    };
    // 젬 기술을 모두 배운 상태(Lv 1) - 새 세이브는 특수 기술이 잠겨 있어 전투 이펙트가 안 나온다.
    const shop = g.controller.shopConfig.skills;
    for (const id of [...Object.keys(shop.color), ...Object.keys(shop.special)]) g.playerState.inventory.data.perm.skills[id] ||= 1;
    const bs = () => g.controller.battleState;
    const typeOf = (color) => GEM_TYPES.findIndex((x) => x.id === color);
    const at = (b, r, c) => r * b.cols + c;
    // 바로 맞춰지는 곳이 없는 깨끗한 보드 + 색 순서대로 (2줄 x 3칸) 심은 수. g.planted = 둘 수의 목록.
    g.stageBoard = (colors, seed) => {
      const b = g.gameState.board, rng = createRng(seed);
      const slots = [[0, 0], [0, b.cols - 3], [2, 0], [2, b.cols - 3], [4, 0], [4, b.cols - 3]];
      for (let tries = 0; tries < 20000; tries++) {
        const grid = Array.from({ length: b.rows * b.cols }, () => Math.floor(rng() * b.typeCount));
        const moves = colors.map((color, k) => {
          const [r, c] = slots[k], ty = typeOf(color);
          grid[at(b, r + 1, c)] = grid[at(b, r + 1, c + 1)] = grid[at(b, r, c + 2)] = ty;
          if (grid[at(b, r + 1, c + 2)] === ty) grid[at(b, r + 1, c + 2)] = (ty + 1) % b.typeCount;
          return { r1: r, c1: c + 2, r2: r + 1, c2: c + 2 };
        });
        if (findMatches({ grid, rows: b.rows, cols: b.cols }).length) continue;
        b.grid = grid;
        b.specials.fill(null); b.occupants.fill(null); b.attachments.fill(null); b.cellStates.fill(null);
        b.rng = rng;
        g.planted = moves;
        return true;
      }
      throw new Error('stageBoard');
    };
    g.playPlanted = (k) => { const m = g.planted[k]; return g.gameState.trySwap(m.r1, m.c1, m.r2, m.c2); };
    g.autoMove = () => {
      const b = g.gameState.board;
      const ok = (r1, c1, r2, c2) => b.isCellStable(r1, c1) && b.isCellStable(r2, c2) && !b.occupants[b.index(r1, c1)] && !b.occupants[b.index(r2, c2)];
      const m = findAnyValidMove(b, (...a) => ok(...a) && Math.random() < 0.3) ?? findAnyValidMove(b, ok);
      if (m) g.gameState.trySwap(m.from.row, m.from.col, m.to.row, m.to.col);
    };
    // 이 층 소환 목록의 적을 길 위 원하는 자리(progress 0~1)에 세운다. 보스는 { boss: 자리, hp: 남은 비율 }. 층 소환은 멈춘다.
    g.mob = (list, hpMul = 1, dmgMul = 1) => {
      const s = bs();
      s.holdSpawns = true;
      s.enemies.length = 0;
      const pool = s.spawns.filter((x) => x.rank !== 'boss');
      const bossStat = s.spawns.find((x) => x.rank === 'boss');
      list.forEach((p, i) => {
        const boss = typeof p === 'object';
        s._spawnEnemy(boss ? bossStat : pool[i % pool.length]);
        const e = s.enemies[s.enemies.length - 1];
        e.progress = boss ? p.boss : p;
        if (!boss) e.maxHealth = Math.max(1, Math.round(e.maxHealth * hpMul));
        e.currentHealth = boss ? Math.round(e.maxHealth * (p.hp ?? 1)) : e.maxHealth;
        e.wallDmg = Math.max(1, Math.round(e.wallDmg * dmgMul));
        if (e.progress >= 1) e._attackTimer = (i % 4) * 0.2;
      });
    };
    g.wall = (ratio) => { const s = bs(); s.wallHealth = Math.round(s.wallMaxHealth * ratio); };
    g.alive = () => bs().enemies.filter((e) => e.state === 'alive').length;
  });
  await wait(1500);
  if (enter) { await page.keyboard.press('Enter'); await wait(3500); }
  return page;
}

// 층 진입 -> 소환 연출이 끝날 때까지 빨리 감기
async function battle(page, floor, level) {
  await page.evaluate(([floor, level]) => {
    const g = window.__gg;
    g.controller.devSetFloor(floor);
    g.controller.devSetAllTowerLevels(level);
    g.enterGame();
    g.controller.battleState.holdSpawns = true;
  }, [floor, level]);
  await page.clock.runFor(7000);
}

const infoPath = (id) => join(TMP, `${id}.json`);
async function record(page, id, sec, actions = {}, snap = true) {
  const dir = join(TMP, id);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const t0 = await page.evaluate(() => { window.__gg.sfx.length = 0; return Date.now(); });
  const acts = Object.fromEntries(Object.entries(actions).map(([t, f]) => [Math.round(Number(t) * FPS), f]));
  const n = Math.round(sec * FPS);
  for (let i = 0; i < n; i++) {
    if (acts[i]) await acts[i](page);
    // 1000/30ms는 정수가 아니라 i번째 프레임까지의 합이 맞게 나눠 준다.
    await page.clock.runFor(Math.round(((i + 1) * 1000) / FPS) - Math.round((i * 1000) / FPS));
    if (snap) await page.screenshot({ path: join(dir, `${String(i).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 95 });
  }
  const st = await page.evaluate(() => ({ sfx: window.__gg.sfx.map((s) => ({ ...s })), alive: window.__gg.alive() }));
  const inf = { frames: n, sfx: st.sfx.map((s) => ({ ...s, t: (s.t - t0) / 1000 })), alive: st.alive };
  inf.cascade = Math.max(0, ...inf.sfx.filter((s) => s.file.startsWith('gem_pop')).map((s) => s.step));
  writeFileSync(infoPath(id), JSON.stringify(inf));
  console.log(`${id}: ${n}f cascade ${inf.cascade} alive ${st.alive} sfx ${inf.sfx.length}`);
  return inf;
}
const ev = (fn, arg) => (p) => p.evaluate(fn, arg);
const combo = (a, b) => ev(([a, b]) => window.__gg.triggerCombo(a, b), [a, b]);
const auto = ev(() => window.__gg.autoMove());
const planted = (k) => ev((k) => window.__gg.playPlanted(k), k);
const stage = (page, o) => page.evaluate((o) => {
  const g = window.__gg;
  if (o.colors) g.stageBoard(o.colors, o.seed ?? 1);
  g.mob(o.mob, o.hpMul, o.dmgMul);
  if (o.specials) for (const k of o.specials) g.addSpecial(k);
  g.wall(o.wall ?? 1);
}, o);
// 시계를 멈춘 채 한 페이지에서 컷을 찍는다.
async function shoot(ids, fn) {
  if (!ids.some(want)) return;
  const page = await open();
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 50);
  await fn(page);
  await page.close();
}
const line = (n, from, to) => Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1));

// 조합·적 수를 바꿔 가며 찍지 않고 돌려 보고, 터진 뒤 적이 가장 적게 남는 것으로 찍는다.
await shoot(['S1'], async (page) => {
  const setup = async (n, seed) => {
    await battle(page, 38, 75);
    await stage(page, { colors: [], seed, mob: [1, 1, 1, 1, 0.95, 0.88, 0.8, 0.7, 0.58, 0.46, 0.34].slice(0, n), wall: 0.06, hpMul: 0.3, dmgMul: 0.15 });
    await page.clock.runFor(700);
  };
  let best = null;
  for (const [kind, n] of [['color', 11], ['color', 9]]) for (const seed of [7, 8, 9]) {
    await setup(n, seed);
    const { alive } = await record(page, 'S1', 2.6, { 0.3: combo('color', kind) }, false);
    if (!best || alive < best.alive) best = { kind, n, seed, alive };
  }
  console.log('S1', best);
  await setup(best.n, best.seed);
  await record(page, 'S1', 4, { 0.3: combo('color', best.kind) });
});
await shoot(['S2'], async (page) => {
  await battle(page, 6, 5);
  await stage(page, { colors: ['red', 'blue', 'yellow', 'purple'], seed: 11, mob: [0.72, 0.66, 0.58, 0.5, 0.4, 0.28], hpMul: 1.6 });
  await page.clock.runFor(500);
  await record(page, 'S2', 5, { 0.4: planted(0), 1.5: planted(1), 2.6: planted(2), 3.7: planted(3) });
});
await shoot(['S3'], async (page) => {
  await battle(page, 27, 22);
  await stage(page, { colors: ['red', 'blue', 'yellow', 'green', 'purple'], seed: 23, mob: line(9, 0.75, 0.3), hpMul: 2.5 });
  await page.clock.runFor(500);
  await record(page, 'S3', 4.5, { 0.3: planted(0), 0.8: planted(1), 1.3: planted(2), 1.8: planted(3), 2.3: planted(4) });
});
await shoot(['S4'], async (page) => {
  await battle(page, 16, 9);
  await stage(page, { colors: ['blue', 'red', 'green', 'purple'], seed: 31, mob: [1, 1, 1, ...line(8, 0.93, 0.3)], wall: 0.22 });
  await page.clock.runFor(300);
  await record(page, 'S4', 4.5, { 0.5: planted(0), 1.3: planted(1), 2.1: planted(2), 2.9: planted(3), 3.6: auto });
});
// 특수 보석 조합: 찍지 않고 보드 seed 여러 개를 먼저 돌려 보고, 연쇄가 제일 긴 seed로 찍는다.
await shoot(['S5'], async (page) => {
  const acts = { 0.4: combo('line', 'line'), 1.9: combo('line', 'bomb'), 3.4: combo('bomb', 'color') };
  const setup = async (seed) => {
    await battle(page, 46, 34);
    await stage(page, { colors: [], seed, mob: line(12, 0.85, 0.15), hpMul: 4, specials: ['line', 'bomb', 'line'] });
    await page.clock.runFor(500);
  };
  let best = null;
  for (let seed = 101; seed < 113; seed++) {
    await setup(seed);
    const inf = await record(page, 'S5', 6, acts, false);
    // 세 조합이 다 발동한 판 중에서 연쇄가 길고 터지는 소리가 많은 것(편집에 쓰는 5.2초까지만 센다).
    const sfx = inf.sfx.filter((x) => x.t < 5.2);
    const score = sfx.length + inf.cascade * 10 + (sfx.some((x) => x.file === 'color_charge') ? 1000 : 0);
    if (!best || score > best.score) best = { seed, score };
  }
  console.log('S5 seed', best);
  await setup(best.seed);
  await record(page, 'S5', 6, acts);
});
await shoot(['S6a'], async (page) => {
  await battle(page, 10, 12);
  await stage(page, { colors: ['blue', 'red'], seed: 41, mob: [{ boss: 0.2 }, 0.46, 0.36, 0.3] });
  await page.clock.runFor(300);
  await record(page, 'S6a', 2.5, { 0.5: planted(0), 1.3: planted(1) });
});
await shoot(['S6b'], async (page) => {
  await battle(page, 40, 34);
  await stage(page, { colors: ['green', 'green', 'red', 'green', 'green'], seed: 43, mob: [{ boss: 0.7, hp: 0.12 }] });
  await page.clock.runFor(300);
  await record(page, 'S6b', 5, { 0.5: planted(0), 1.2: planted(1), 1.9: planted(3), 2.5: planted(4) });
});
await shoot(['S7'], async (page) => {
  await page.evaluate(() => {
    const g = window.__gg;
    g.controller.devSetFloor(34);
    g.playerState.towerLevels.splice(0, 5, 19, 34, 49, 34, 49);
    g.openPrep('village', 'statue');
  });
  await page.clock.runFor(800);
  const L = await page.evaluate(() => {
    const l = window.__gg.renderer.prepLayout;
    return { k: l.scale, rows: l.statue.rows.map((r) => r.upgrade) };
  });
  const unit = await page.evaluate(() => window.innerWidth / 360); // 논리 360폭 -> CSS px
  const tap = (r) => async (p) => { await p.mouse.click((r.x + r.width / 2) * L.k * unit, (r.y + r.height / 2) * L.k * unit); };
  await record(page, 'S7', 4, Object.fromEntries(L.rows.map((r, i) => [0.5 + i * 0.45, tap(r)])));
});
await shoot(['S8a', 'S8b', 'S8c'], async (page) => {
  for (const [id, floor, level] of [['S8a', 34, 30], ['S8b', 17, 16], ['S8c', 7, 10]]) {
    await battle(page, floor, level);
    await stage(page, { colors: ['red', 'purple', 'blue', 'green'], seed: 51 + floor, mob: line(8, 0.8, 0.2) });
    await page.clock.runFor(400);
    await record(page, id, 2.5, { 0.2: planted(0), 0.5: planted(1), 0.9: planted(2), 1.4: planted(3) });
  }
});
if (want('S9')) {
  const page = await open({ enter: false });
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 50);
  await record(page, 'S9', 5);
  await page.close();
}

// ---- 소리: 컷마다 효과음 시각을 48k 스테레오로 섞는다 ----
const pcmCache = new Map();
function pcm(file) {
  if (!pcmCache.has(file)) {
    const buf = ff(['-i', file, '-f', 'f32le', '-ac', '2', '-ar', String(RATE), '-']);
    pcmCache.set(file, new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)));
  }
  return pcmCache.get(file);
}
function addAt(dst, src, sec, vol, maxSec = Infinity) {
  let o = Math.round(sec * RATE) * 2;
  let s = 0;
  if (o < 0) { s = -o; o = 0; }
  const end = Math.min(src.length - s, dst.length - o, maxSec * RATE * 2);
  const fade = RATE * 0.2; // 끝 0.1초는 줄여서 뚝 끊기지 않게
  for (let i = 0; i < end; i++) dst[o + i] += src[s + i] * vol * Math.min(1, (end - i) / fade);
}
const sfxFile = (f) => `assets/sfx/ogg/${f}.ogg`;
// 넘치는 소리는 부드럽게 눌러(tanh) 찢어지지 않게 한다.
function savePcm(buf, path) {
  for (let i = 0; i < buf.length; i++) buf[i] = Math.tanh(buf[i]) * 0.6; // AAC 변환 뒤 피크가 0dB를 넘지 않게
  writeFileSync(path, Buffer.from(buf.buffer));
}
const rawIn = (path) => ['-f', 'f32le', '-ac', '2', '-ar', String(RATE), '-i', path];
const info = (id) => JSON.parse(readFileSync(infoPath(id), 'utf8'));
const dirOf = (id) => join(TMP, info(id).dir ?? id);
const VENC = ['-c:v', 'libx264', '-crf', '17', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-r', String(FPS)];

// ---- 자막(게임 폰트) ----
const font = readFileSync('assets/fonts/Galmuri11.woff2').toString('base64');
const comp = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
for (const s of EDIT) {
  const top = s.end ? 1570 : s.top ? 20 : 706;
  await comp.setContent(`<!doctype html><style>@font-face { font-family: G; src: url(data:font/woff2;base64,${font}); }
    html, body { margin: 0; background: transparent; -webkit-font-smoothing: none; }
    div { position: absolute; left: 0; top: ${top}px; width: 1080px; height: 108px; display: flex; align-items: center; justify-content: center;
      font: ${s.end ? 72 : 60}px G; color: #f3d77a; text-shadow: 4px 4px 0 #2a0a14; box-sizing: border-box;
      ${s.end ? '' : 'background: #0d0a10; border-top: 4px solid #8a6a2a; border-bottom: 4px solid #8a6a2a;'} }</style><div>${en ? s.en : s.caption}</div>`);
  await comp.evaluate(() => document.fonts.ready);
  await comp.screenshot({ path: join(TMP, `${s.id}_cap.png`), omitBackground: true });
}
await browser.close();

// ---- 원본 컷(자막 없음, 효과음만) ----
for (const id of new Set(EDIT.flatMap((s) => s.parts.map((p) => p[0])))) {
  if (!want(id) && existsSync(`${CUT_DIR}/${id}.mp4`)) continue;
  const inf = info(id);
  const a = new Float32Array(Math.round((inf.frames / FPS) * RATE) * 2);
  for (const s of inf.sfx) addAt(a, pcm(sfxFile(s.file)), s.t, s.vol * 0.8);
  const pcmPath = join(TMP, `${id}.f32`);
  savePcm(a, pcmPath);
  ff(['-framerate', String(FPS), '-i', join(dirOf(id), '%04d.jpg'), ...rawIn(pcmPath), '-vf', 'scale=out_range=tv,format=yuv420p', ...VENC, '-c:a', 'aac', '-b:a', '192k', `${CUT_DIR}/${id}.mp4`]);
}

// ---- 편집 ----
const total = EDIT.reduce((a, s) => a + s.parts.reduce((b, p) => b + p[2], 0), 0);
const mix = new Float32Array(Math.round(total * RATE) * 2);
const list = [];
let t = 0;
for (const s of EDIT) {
  s.parts.forEach(([id, from, len], k) => {
    const out = join(TMP, `${s.id}_${k}.mp4`);
    const frames = Math.round(len * FPS);
    const start = Math.round(from * FPS);
    if (start + frames > info(id).frames) throw new Error(`${id}: 촬영본이 짧다`);
    ff(['-framerate', String(FPS), '-start_number', String(start), '-i', join(dirOf(id), '%04d.jpg'), '-i', join(TMP, `${s.id}_cap.png`),
      '-filter_complex', `[0:v][1:v]overlay,scale=out_range=tv,format=yuv420p${s.end ? `,fade=t=out:st=${len - 0.4}:d=0.4` : ''}[v]`, '-map', '[v]', '-frames:v', String(frames), ...VENC, out]);
    list.push(out);
    // 컷이 끝나도 여운 0.6초까지는 이어지게(다음 컷 위에 겹침), 그 뒤로는 자른다.
    for (const e of info(id).sfx) if (e.t >= from - 0.05 && e.t < from + len) addAt(mix, pcm(sfxFile(e.file)), t + e.t - from, e.vol * 0.8, from + len - e.t + 0.6);
    t += len;
  });
}
const bgm = pcm('assets/audio/bgm/bgm_boss.mp3');
for (let i = 0; i < mix.length; i++) {
  const sec = (i >> 1) / RATE;
  mix[i] += (bgm[i] ?? 0) * 0.45;
  mix[i] *= Math.min(1, sec / 0.1, (total - sec) / 1.2);
}
const mixPath = join(TMP, 'mix.f32');
savePcm(mix, mixPath);
writeFileSync(join(TMP, 'list.txt'), list.map((p) => `file '${p.replace(/\\/g, '/')}'`).join('\n'));
ff(['-f', 'concat', '-safe', '0', '-i', join(TMP, 'list.txt'), ...rawIn(mixPath), '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', OUT]);
console.log(`done ${OUT} (${total.toFixed(1)}s)`);
