// manifest.json(이미지 경로) + effects.json(이펙트 파라미터)을 읽어 Image들을 로드한다.
// 잼 이미지는 assets/gems/manifest.json(별도 패키지, assets/gems/README.md 참고) 기준.
// 모든 fetch/파싱 실패도 throw하지 않고 빈 설정으로 계속 진행한다 -
// CanvasRenderer는 이 결과가 비어있어도(this.assets===null과 동일하게) 색 도형으로
// fallback해서 그릴 수 있어야 한다.
import { audio } from '../audio/AudioManager.js';
import { buildOutlineSheets, atkKey } from './guardianFx.js';
import { resolveAssetUrl } from '../platform/index.js';

async function fetchJson(path) {
  try {
    const res = await fetch(path);
    if (!res.ok) return {};
    return await res.json();
  } catch {
    return {};
  }
}

// 스프라이트의 투명 여백(원본 크기 기준, top/left/right px). 몬스터마다 캔버스 안에서
// 실제 그림이 차지하는 영역이 달라 1) 이름/HP 바가 들쭉날쭉하고 2) 성벽 충돌 시 중심
// 기준이라 그림이 벽에 끼어 보이던 문제 - 실제로 그려지는 픽셀의 경계를 찾아 렌더러가
// 그 기준으로 맞출 수 있게 한다. getImageData 실패(CORS 등) 시 전부 0(기존 동작 유지).
function computeSpriteTrim(img) {
  try {
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (!w || !h) return { top: 0, left: 0, right: 0 };
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, w, h);
    let top = 0;
    let foundTop = false;
    let minX = w;
    let maxX = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] <= 10) continue;
        if (!foundTop) {
          top = y;
          foundTop = true;
        }
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
    }
    if (maxX < 0) return { top: 0, left: 0, right: 0 };
    return { top, left: minX, right: w - 1 - maxX };
  } catch {
    return { top: 0, left: 0, right: 0 };
  }
}

// 성공/실패 모두 "처리됨"으로 resolve한다(실패해도 진행률이 멈추지 않도록).
// export: titleScreen.js도 같은 패턴으로 개별 이미지를 로드한다.
// trim: 픽셀 전체를 스캔해서 비싸다(전체 에셋에 돌리면 로딩 8초) - 여백을 쓰는 적 스프라이트만 켠다.
export function loadImage(src, trim = false) {
  return new Promise((resolve) => {
    const img = new Image();
    const state = { img, loaded: false, failed: false, topTrim: 0, leftTrim: 0, rightTrim: 0 };
    img.onload = () => {
      state.loaded = true;
      if (trim) {
        const t = computeSpriteTrim(img);
        state.topTrim = t.top;
        state.leftTrim = t.left;
        state.rightTrim = t.right;
      }
      resolve(state);
    };
    img.onerror = () => {
      state.failed = true;
      resolve(state);
    };
    resolveAssetUrl(src).then((url) => {
      img.src = url;
    });
  });
}

const GEM_VARIANTS = ['normal', 'line_h', 'line_v', 'bomb', 'box'];

const hexToRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

// assets/skills/README.md "틴트 규칙" - 회색 마스크 4색을 ramp로 바꾼 캔버스(로드 시 1회).
export function tintSheet(img, maskColors, ramp) {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const id = ctx.getImageData(0, 0, c.width, c.height);
  const d = id.data;
  const from = maskColors.map(hexToRgb);
  const to = ramp.map(hexToRgb);
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    for (let k = 0; k < from.length; k++) {
      if (d[i] === from[k][0] && d[i + 1] === from[k][1] && d[i + 2] === from[k][2]) {
        d[i] = to[k][0];
        d[i + 1] = to[k][1];
        d[i + 2] = to[k][2];
        break;
      }
    }
  }
  ctx.putImageData(id, 0, 0);
  return c;
}

// onProgress(loadedCount, totalCount)를 받아 로드 진행률을 알려준다.
// 반환값: CanvasRenderer.setAssets()에 그대로 꽂아 쓸 수 있는 형태.
export async function loadAssets(onProgress) {
  const [manifest, gemManifest, effectsConfig, sfxManifest, towerManifest, statueManifest, uiManifest, menuUiManifest, uiFont, obstacleManifest, effectFxManifest, bgManifest, enemiesConfig, summonManifest, skillManifest, shopUiManifest, rankingUiManifest, missionsUiManifest, monsterFxManifest, guardianFxManifest, guardianAtkManifest, spiritManifest, castManifest, chainFont] = await Promise.all([
    fetchJson('assets/manifest.json'),
    fetchJson('assets/gems/manifest.json'),
    fetchJson('src/config/effects.json'),
    fetchJson('assets/sfx/manifest.json'),
    fetchJson('assets/towers/manifest.json'),
    fetchJson('assets/statues/manifest.json'),
    fetchJson('assets/ui/manifest.json'),
    fetchJson('assets/ui/menu/manifest.json'),
    fetchJson('assets/ui/font/font.json'),
    fetchJson('assets/obstacles/manifest.json'),
    fetchJson('assets/effects/manifest.json'),
    fetchJson('assets/backgrounds/manifest.json'),
    fetchJson('config/enemies.json'),
    fetchJson('assets/summon/manifest.json'),
    fetchJson('assets/skills/manifest.json'),
    fetchJson('assets/ui/shop/manifest.json'),
    fetchJson('assets/ui/ranking/manifest.json'),
    fetchJson('assets/ui/missions/manifest.json'), // 임무 팝업 - files에 적힌 그림만(없으면 자리 표시)
    fetchJson('assets/effects/monster/manifest.json'),
    fetchJson('assets/guardians/fx/manifest.json'),
    fetchJson('assets/guardians/fx/attack_manifest.json'),
    fetchJson('assets/spirits/manifest.json'),
    fetchJson('assets/guardians/cast/cast_manifest.json'),
    fetchJson('assets/ui/font/chain.json'), // "N연쇄!" 이미지 폰트 - 그림은 ui 버킷에 "font/chain_*.png" 키로
  ]);

  const jobs = [];
  // 효과음(assets/sfx) - 이미지와 같은 jobs/bucket 패턴으로 프리로더 진행률에 포함시킨다.
  // 디코드 실패는 AudioManager가 흡수한다(그 소리만 무음, 게임은 계속).
  audio.setManifest(sfxManifest);
  for (const file of audio.fileNames()) jobs.push({ bucket: 'sfx', file });

  for (const [color, variants] of Object.entries(gemManifest.gems ?? {})) {
    for (const variant of GEM_VARIANTS) {
      const src = variants?.[variant];
      if (src) jobs.push({ bucket: 'gem', key: `${color}_${variant}`, src: `assets/gems/${src}` });
    }
  }
  if (gemManifest.color?.static) {
    jobs.push({ bucket: 'gemColor', key: null, src: `assets/gems/${gemManifest.color.static}` });
  }
  for (const [key, anim] of Object.entries(gemManifest.anims ?? {})) {
    jobs.push({ bucket: 'gemAnim', key, src: `assets/gems/${anim.sheet}`, anim });
  }
  // 적 스프라이트(assets/enemies) - enemies.json monsters[id].anim.walk 패턴의 {i}를 frames
  // 값으로 바꿔 .png 프레임 여러 장을 로드한다(몬스터마다 파일이 따로 - 한 장짜리 시트가
  // 아니다). 전투 중 적은 항상 걷거나 성벽을 때리는 중이라 idle은 쓰지 않는다
  // (shortcut: 대기 상태가 생기면 anim.idle 패턴으로 이 루프를 한 번 더 돌리면 됨).
  const enemyFrameCounts = new Map();
  const spriteDir = enemiesConfig.spriteDir ?? 'assets/enemies/';
  for (const [mid, m] of Object.entries(enemiesConfig.monsters ?? {})) {
    const pattern = m.anim?.walk;
    const frames = m.anim?.frames ?? [0];
    if (!pattern) continue;
    enemyFrameCounts.set(mid, frames.length);
    frames.forEach((i, order) => {
      jobs.push({ bucket: 'enemyFrame', key: mid, order, src: `${spriteDir}${pattern.replace('{i}', i)}.png` });
    });
  }

  // 탑 그림(assets/statues) - 받침 위 잼 대신 보석 석상을 그린다(assets/statues/README.md).
  // towerAnims 키는 기존 렌더러(battleRenderer.js)가 찾는 이름(tower_idle_{색})을 그대로
  // 쓴다 - 공격 프레임은 없으므로(README) tower_attack_{색}는 로드하지 않고, 렌더러가 attack
  // 모드에서도 idle로 그린다. 투사체는 기존 assets/towers 쪽을 그대로 쓴다(그림만 교체,
  // 공격 로직/투사체는 유지).
  for (const [color, statue] of Object.entries(statueManifest.statues ?? {})) {
    jobs.push({ bucket: 'towerImage', key: color, src: `assets/statues/${statue.file}` });
  }
  for (const color of statueManifest.colors ?? []) {
    const anim = statueManifest.anims?.[`statue_idle_${color}`];
    if (anim) jobs.push({ bucket: 'towerAnim', key: `tower_idle_${color}`, color, src: `assets/statues/${anim.sheet}`, anim });
    // 공격 시트가 있는 그림(수호자)만 - 없으면 렌더러가 공격 중에도 idle을 그린다.
    const attack = statueManifest.anims?.[`statue_attack_${color}`];
    if (attack) jobs.push({ bucket: 'towerAnim', key: `tower_attack_${color}`, color, src: `assets/statues/${attack.sheet}`, anim: attack });
    // 레벨 등급 시트(manifest look) - 목록에 있는 것만 로드해 없는 등급의 404를 막는다. 키 "tower_{idle|attack}_{색}_g{등급}".
    for (const g of statueManifest.look?.[color] ?? []) {
      if (anim) jobs.push({ bucket: 'towerAnim', key: `tower_idle_${color}_g${g}`, color, src: `assets/statues/${anim.sheet.replace(/\.png$/, `_g${g}.png`)}`, anim });
      if (attack) jobs.push({ bucket: 'towerAnim', key: `tower_attack_${color}_g${g}`, color, src: `assets/statues/${attack.sheet.replace(/\.png$/, `_g${g}.png`)}`, anim: attack });
    }
  }
  // towerManifest가 fetch 실패로 {}이면 아래 Object.entries가 빈 객체를 돌려주므로
  // towerProjectiles가 빈 Map으로 남고, 렌더러는 기존 색 점으로 fallback한다(assets/towers/README.md).
  for (const [color, proj] of Object.entries(towerManifest.projectiles ?? {})) {
    jobs.push({ bucket: 'towerProjectile', key: color, src: `assets/towers/${proj.sheet}`, anim: proj });
  }

  // 인게임 UI(assets/ui) - manifest.json에 나열된 모든 파일을 키(예: "icons/gold.png")
  // 그대로 Map 키로 써서 로드한다. font.json의 변형(variants)은 색상별 데미지 숫자 폰트.
  for (const path of Object.keys(uiManifest.assets ?? {})) {
    jobs.push({ bucket: 'ui', key: path, src: `assets/ui/${path}` });
  }
  // 메인 메뉴 UI(assets/ui/menu)는 manifest가 따로지만 규격이 같아, "menu/<파일>" 경로를
  // 키로 같은 uiImages/uiManifest에 합쳐 넣는다 - uiKit의 getUi/getUiMeta/drawNine을 그대로 쓴다.
  uiManifest.assets ??= {};
  for (const meta of Object.values(menuUiManifest.assets ?? {})) {
    const path = `menu/${meta.file}`;
    uiManifest.assets[path] = meta;
    jobs.push({ bucket: 'ui', key: path, src: `assets/ui/${path}` });
  }
  // 상점 아이콘(assets/ui/shop) - manifest.icons[name].src = "ui/shop/x.png" -> 키 "shop/x.png"(같은 uiImages).
  for (const meta of Object.values(shopUiManifest.icons ?? {})) {
    const path = meta.src.replace(/^ui\//, '');
    uiManifest.assets[path] = meta;
    jobs.push({ bucket: 'ui', key: path, src: `assets/${meta.src}` });
  }
  // 랭킹 팝업(assets/ui/ranking) - files[name] -> 키 "ranking/<name>.png". podium은 slice 5(사방),
  // ribbon은 가로 3-slice(좌·우만) -> drawNine용 [l, t, r, b]로 바꿔 둔다.
  for (const [name, meta] of Object.entries(rankingUiManifest.files ?? {})) {
    const path = `ranking/${name}.png`;
    const slice = meta.slice3h ? [meta.slice3h.left, 0, meta.slice3h.right, 0] : meta.slice ? [meta.slice, meta.slice, meta.slice, meta.slice] : undefined;
    uiManifest.assets[path] = { ...meta, slice };
    jobs.push({ bucket: 'ui', key: path, src: `assets/ui/${path}` });
  }
  // 임무 팝업(assets/ui/missions) - files[name] -> 키 "missions/<name>.png". slice(숫자) = 사방 같은 9-slice.
  for (const [name, meta] of Object.entries(missionsUiManifest.files ?? {})) {
    const path = `missions/${name}.png`;
    uiManifest.assets[path] = { ...meta, slice: meta.slice ? [meta.slice, meta.slice, meta.slice, meta.slice] : undefined };
    jobs.push({ bucket: 'ui', key: path, src: `assets/ui/${path}` });
  }
  for (const [variant, relPath] of Object.entries(uiFont.variants ?? {})) {
    jobs.push({ bucket: 'uiFont', key: variant, src: `assets/ui/${relPath}` });
  }
  for (const t of [...Object.values(chainFont.tiers ?? {}), ...Object.values(chainFont.words ?? {}).flatMap(Object.values)]) {
    jobs.push({ bucket: 'ui', key: t.file, src: `assets/ui/${t.file}` });
  }

  // 퍼즐 방해요소(assets/obstacles) - manifest.obstacles의 각 종류별 정지 이미지(image) +
  // hp별 이미지(hpImages)를 obstacleImages에, manifest.anims의 8개 스프라이트 시트를
  // obstacleAnims에 담는다(잼/탑 로더와 같은 jobs 배열 + bucket 패턴, README 참고).
  for (const [id, cfg] of Object.entries(obstacleManifest.obstacles ?? {})) {
    if (cfg.image) jobs.push({ bucket: 'obstacleImage', key: id, src: `assets/obstacles/${cfg.image}` });
    for (const [hp, img] of Object.entries(cfg.hpImages ?? {})) {
      jobs.push({ bucket: 'obstacleImage', key: `${id}_hp${hp}`, src: `assets/obstacles/${img}` });
    }
    if (cfg.digits?.sheet) jobs.push({ bucket: 'obstacleImage', key: `${id}_digits`, src: `assets/obstacles/${cfg.digits.sheet}` });
  }
  for (const [key, anim] of Object.entries(obstacleManifest.anims ?? {})) {
    jobs.push({ bucket: 'obstacleAnim', key, src: `assets/obstacles/${anim.sheet}`, anim });
  }

  // 잼 터짐 이펙트(assets/effects) - obstacleAnims와 같은 jobs/bucket 패턴. 타이밍 규칙
  // (line.stepMs, bomb.hitMs, box.*, color.*)은 effectFxManifest로 그대로 넘긴다
  // (assets/effects/README.md 참고).
  for (const [key, anim] of Object.entries(effectFxManifest.anims ?? {})) {
    jobs.push({ bucket: 'effectAnim', key, src: `assets/effects/${anim.sheet}`, anim });
  }

  // 층별 전투 배경(assets/backgrounds) - sheets/*(층 시트)와 plinths/*(테마별 석상 받침)를
  // manifest.json에 나열된 그대로 키(시트 이름 / "{theme}_{color}")로 로드한다. 프레임 크기 등은
  // manifest.json 최상위/plinth 값이 공통이므로 bgManifest를 그대로 battleRenderer에 넘긴다.
  for (const [name, cfg] of Object.entries(bgManifest.sheets ?? {})) {
    jobs.push({ bucket: 'bgSheet', key: name, src: `assets/backgrounds/${cfg.file}` });
  }
  for (const [key, cfg] of Object.entries(bgManifest.plinths ?? {})) {
    jobs.push({ bucket: 'bgPlinth', key, src: `assets/backgrounds/${cfg.file}` });
  }

  // 석상 소환 빛기둥(assets/summon) - pillar_back/pillar_front/statue_summon 시트를 색마다
  // 로드한다(assets/summon/README.md). 로딩 실패(이 fetchJson이 {}를 돌려주거나 개별
  // 이미지가 실패)해도 battleRenderer가 연출 없이 석상을 바로 보여주면 되므로 별도 처리 없이
  // 그대로 진행한다(잼/탑 로더와 같은 jobs/bucket 패턴).
  for (const [key, anim] of Object.entries(summonManifest.anims ?? {})) {
    jobs.push({ bucket: 'summonAnim', key, src: `assets/summon/${anim.sheet}`, anim });
  }

  // 젬 기술 v3 전투 이펙트(assets/skills). mask 시트(hit, gem_mini)는 아래 로드 콜백에서 5색 틴트.
  for (const [key, anim] of Object.entries(skillManifest.anims ?? {})) {
    jobs.push({ bucket: 'skillAnim', key, src: `assets/skills/${anim.sheet}`, anim });
  }

  // 몬스터 타격·사망 이펙트(assets/effects/monster) - hit_{색}, death_smoke_s/l, death_soul. 루프 없음.
  for (const [key, anim] of Object.entries(monsterFxManifest.anims ?? {})) {
    jobs.push({ bucket: 'monsterFx', key, src: `assets/effects/monster/${anim.sheet}`, anim });
  }

  // 수호자 레벨 구간 이펙트(assets/guardians/fx) - ground/motes/shard/back 시트를 색마다. 키 "{종류}_{색}".
  for (const color of statueManifest.colors ?? []) {
    for (const kind of ['ground', 'motes', 'shard', 'back']) {
      const file = guardianFxManifest[kind]?.file;
      if (file) jobs.push({ bucket: 'guardianFx', key: `${kind}_${color}`, src: `assets/guardians/fx/${file.replace('{color}', color)}` });
    }
  }

  // 수호자 일반 공격 연출(attack_manifest.json) - proj/cast/hit[tier][색], residue[색]. 키는 guardianFx.atkKey.
  for (const kind of ['proj', 'cast', 'hit']) {
    for (const [tier, byColor] of Object.entries(guardianAtkManifest[kind] ?? {})) {
      for (const color of Object.keys(byColor)) jobs.push({ bucket: 'guardianAtk', key: atkKey(kind, tier, color), src: `assets/guardians/fx/atk_${kind}${tier}_${color}.png` });
    }
  }
  for (const color of Object.keys(guardianAtkManifest.residue ?? {})) jobs.push({ bucket: 'guardianAtk', key: atkKey('residue', 0, color), src: `assets/guardians/fx/atk_residue_${color}.png` });

  // 수호자 시전 연출(assets/guardians/cast) - 회색 마스크 2장을 5색 틴트. 실패하면 그 그림만 생략.
  for (const key of ['sigil', 'orb']) {
    const sheet = castManifest[key]?.sheet;
    if (sheet) jobs.push({ bucket: 'castMask', key, src: `assets/guardians/cast/${sheet}` });
  }
  const castSheets = {}; // { sigil: { 색: canvas }, orb: { ... } }

  const gemImages = new Map();
  const gemAnims = new Map();
  const enemySprites = new Map(); // monster id -> 프레임 state[](순서대로, 로드 완료 순서가 아니라 anim.frames 순서).
  const towerImages = new Map();
  const towerAnims = new Map();
  const towerProjectiles = new Map();
  const uiImages = new Map();
  const uiFontImages = new Map();
  const obstacleImages = new Map();
  const obstacleAnims = new Map();
  const effectAnims = new Map();
  const bgSheets = new Map();
  const bgPlinths = new Map();
  // 정령 대기 시트(assets/spirits) - 한 장에 정령마다 한 줄(10x10 4프레임), manifest.spirits[id] = 줄 번호.
  // 아직 그리는 곳이 없다(정령 시스템 대기).
  // 초상 시트(24x24, portraitCols열, manifest.portraits[id] = 칸 번호)도 한 장. 정령석 아이콘은 uiManifest(icons/spirit_stone.png).
  if (spiritManifest.sheet) jobs.push({ bucket: 'spirit', src: `assets/spirits/${spiritManifest.sheet}` });
  if (spiritManifest.portraitSheet) jobs.push({ bucket: 'spiritPortrait', src: `assets/spirits/${spiritManifest.portraitSheet}` });

  let spiritSheet = null;
  let spiritPortraitSheet = null;
  const summonAnims = new Map();
  const skillAnims = new Map();
  const monsterFxAnims = new Map();
  const guardianFxSheets = new Map();
  const guardianAtkSheets = new Map();
  let gemColorImage = null;

  const total = jobs.length;
  let loaded = 0;
  onProgress?.(0, total);

  await Promise.all(
    jobs.map(async (job) => {
      if (job.bucket === 'sfx') {
        await audio.loadFile(job.file);
        loaded += 1;
        onProgress?.(loaded, total);
        return;
      }
      const state = await loadImage(job.src, job.bucket === 'enemyFrame');
      loaded += 1;
      onProgress?.(loaded, total);
      if (job.bucket === 'gem') gemImages.set(job.key, state);
      else if (job.bucket === 'gemColor') gemColorImage = state;
      else if (job.bucket === 'gemAnim') {
        gemAnims.set(job.key, {
          state,
          frameW: job.anim.frameW,
          frameH: job.anim.frameH,
          frames: job.anim.frames,
          frameMs: job.anim.frameMs,
        });
      } else if (job.bucket === 'enemyFrame') {
        let arr = enemySprites.get(job.key);
        if (!arr) {
          arr = new Array(enemyFrameCounts.get(job.key)).fill(null);
          enemySprites.set(job.key, arr);
        }
        arr[job.order] = state;
      } else if (job.bucket === 'towerImage') towerImages.set(job.key, state);
      else if (job.bucket === 'towerAnim') {
        // 프레임 수 = 시트 너비 / frameW(등급 idle은 12장, 기본은 4장 - 같은 manifest 항목을 쓴다).
        const frames = state.loaded && !state.failed ? Math.floor(state.img.width / job.anim.frameW) : job.anim.frames;
        towerAnims.set(job.key, {
          state,
          frameW: job.anim.frameW,
          frameH: job.anim.frameH,
          frames,
          frameMs: job.anim.frameMs,
          loop: job.anim.loop,
          fireFrame: job.anim.fireFrame,
          drawScale: job.anim.drawScale, // 있으면 칸 맞춤 대신 이 배율로 그린다(수호자)
          muzzle: job.anim.muzzle, // 공격 시트의 발사 위치(화면에서 보이는 방향 기준 원본 좌표)
          // 수호자(drawScale 있는 시트)만 - 레벨 이펙트 tier 3+ 윤곽 { bright, dim } 스트립, 로드 때 한 번.
          outline: (() => {
            const colors = guardianFxManifest.outline?.colors?.[job.color];
            if (!job.anim.drawScale || !colors || !state.loaded || state.failed) return null;
            return buildOutlineSheets(state.img, job.anim.frameW, job.anim.frameH, frames, colors); // 시트마다 따로
          })(),
        });
      } else if (job.bucket === 'towerProjectile') {
        towerProjectiles.set(job.key, {
          state,
          frameW: job.anim.frameW,
          frameH: job.anim.frameH,
          frames: job.anim.frames,
          frameMs: job.anim.frameMs,
          loop: job.anim.loop,
        });
      } else if (job.bucket === 'ui') uiImages.set(job.key, state);
      else if (job.bucket === 'uiFont') uiFontImages.set(job.key, state);
      else if (job.bucket === 'obstacleImage') obstacleImages.set(job.key, state);
      else if (job.bucket === 'obstacleAnim') {
        obstacleAnims.set(job.key, {
          state,
          frameW: job.anim.frameW,
          frameH: job.anim.frameH,
          frames: job.anim.frames,
          frameMs: job.anim.frameMs,
          loop: job.anim.loop,
          facing: job.anim.facing,
          pivot: job.anim.pivot,
        });
      } else if (job.bucket === 'effectAnim') {
        effectAnims.set(job.key, {
          state,
          frameW: job.anim.frameW,
          frameH: job.anim.frameH,
          frames: job.anim.frames,
          frameMs: job.anim.frameMs,
          loop: job.anim.loop,
        });
      } else if (job.bucket === 'bgSheet') bgSheets.set(job.key, state);
      else if (job.bucket === 'bgPlinth') bgPlinths.set(job.key, state);
      else if (job.bucket === 'skillAnim') {
        const entry = { ...job.anim, state, tinted: null };
        const tint = skillManifest.tint;
        if (job.anim.mask && state.loaded && tint) {
          entry.tinted = {};
          for (const [color, ramp] of Object.entries(tint.ramps)) entry.tinted[color] = tintSheet(state.img, tint.maskColors, ramp);
        }
        skillAnims.set(job.key, entry);
      } else if (job.bucket === 'monsterFx') {
        monsterFxAnims.set(job.key, { ...job.anim, state });
      } else if (job.bucket === 'guardianFx') guardianFxSheets.set(job.key, state);
      else if (job.bucket === 'guardianAtk') guardianAtkSheets.set(job.key, state);
      else if (job.bucket === 'castMask') {
        const tint = castManifest.tint;
        if (state.loaded && !state.failed && tint) {
          castSheets[job.key] = {};
          for (const [color, ramp] of Object.entries(tint.ramps)) castSheets[job.key][color] = tintSheet(state.img, tint.maskColors, ramp);
        }
      }
      else if (job.bucket === 'spirit') spiritSheet = state;
      else if (job.bucket === 'spiritPortrait') spiritPortraitSheet = state;
      else if (job.bucket === 'summonAnim') {
        summonAnims.set(job.key, { state, frameW: job.anim.frameW, frameH: job.anim.frameH, frames: job.anim.frames });
      }
    })
  );

  return {
    gemImages,
    gemAnims,
    gemColorImage,
    gemImageSmoothing: gemManifest.imageSmoothing ?? false,
    // 이미지 48px(잼 몸통 32px + 효과용 여백 8px씩) - 렌더러는 이 둘의 비율로 칸 크기에 맞는
    // 그리기 배율을 구한다(assets/gems/README.md 참고). manifest 로드 실패 시에도 fallback
    // 도형만 그리면 되므로 기본값(48/32)을 그대로 둔다.
    gemTileSize: gemManifest.tileSize ?? 48,
    gemBodySize: gemManifest.bodySize ?? 32,
    enemySprites,
    enemySpriteRules: enemiesConfig.spriteRules ?? {},
    towerImages,
    towerAnims,
    towerProjectiles,
    // battleRenderer가 frameW/frameH/drawScale/muzzle을 읽는 곳 - 그림을 석상으로 바꿨으니
    // 이 수치도 statueManifest 기준(투사체 발사 위치 등)으로 맞춘다.
    towerManifest: statueManifest,
    rankingHall: rankingUiManifest.hall ?? null, // 명예의 전당 좌표(assets/ui/ranking/manifest.json hall)
    uiImages,
    uiManifest,
    uiFont,
    uiFontImages,
    chainFont,
    obstacleImages,
    obstacleAnims,
    obstacleManifest,
    effectAnims,
    effectFxManifest,
    bgManifest,
    bgSheets,
    bgPlinths,
    // 석상 소환 연출(assets/summon) - battleRenderer가 pillarFrame/statueFrame 오프셋,
    // staggerMs/frameMs(BattleState.summon.elapsedMs와 같은 pickSummonFrame 계산용),
    // landFrame 등을 이 manifest에서 그대로 읽는다. fetch 실패 시 {}라 frameMs가 없고,
    // 렌더는 그 경우 연출 없이 statue_idle로 바로 그린다.
    summonManifest,
    summonAnims,
    // 젬 기술 이펙트(assets/skills/manifest.json) - battleRenderer의 SkillFx가 skills/colorEffects 규칙을 읽는다.
    skillManifest,
    skillAnims,
    // 몬스터 타격·사망(assets/effects/monster/README.md) - battleRenderer가 hit/death 타이밍·flashMap을 읽는다.
    monsterFxManifest,
    monsterFxAnims,
    // 수호자 레벨 구간 이펙트(assets/guardians/fx/manifest.json) - guardianFx.js가 읽는다.
    guardianFxManifest,
    guardianFxSheets,
    // 수호자 일반 공격 연출(attack_manifest.json) - 실패하면 battleRenderer가 proj_/hit_{색}으로 대체.
    guardianAtkManifest,
    guardianAtkSheets,
    // 수호자 시전 연출(guardianCast.js) - manifest가 {}면 포즈·마법진·지연 모두 생략(기존 그대로).
    castManifest,
    castSheets,
    // 정령 대기 시트 한 장(assets/spirits/manifest.json: frameW/frameH/frames/frameMs, spirits[id] = 줄 번호).
    spiritManifest,
    spiritSheet,
    spiritPortraitSheet,
    // manifest.tileSize/bodySize/drawScale은 잼과 같은 규격(assets/obstacles/README.md) -
    // manifest 로드 실패 시에도 fallback 도형만 그리면 되므로 기본값을 그대로 둔다.
    obstacleTileSize: obstacleManifest.tileSize ?? 48,
    obstacleBodySize: obstacleManifest.bodySize ?? 32,
    obstacleDrawScale: obstacleManifest.drawScale ?? 2,
    effectsConfig,
  };
}

// 하단 아이템 아이콘(assets/items/manifest.json의 icons[id].src, 14x14 - id = config/items.json 키)과
// 망치 명중 번쩍(skills/sheets/hit.png). 실패한 항목은 failed 상태로 남고 렌더가 코드 도형으로 대체한다.
export async function loadItemAssets(ids) {
  const itemManifest = await fetchJson('assets/items/manifest.json');
  const [hit, ...states] = await Promise.all([
    loadImage('assets/skills/sheets/hit.png'),
    ...ids.map((id) => loadImage(`assets/${itemManifest.icons?.[id]?.src ?? `items/${id}.png`}`)),
  ]);
  return { hit, icons: new Map(ids.map((id, i) => [id, states[i]])) };
}
