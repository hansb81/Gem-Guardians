// itch 빌드 에셋 묶기(docs/itch.md §2): itch는 압축 해제 후 파일 1,000개 제한 - dist-itch의 assets/·config/·src/config/를
// packs/<이름>.bin + packs/index.json으로 합치고 원본은 지운다. 런타임은 src/platform/itch/packs.js.
// 팩 단위 = 최상위 폴더 하나(assets/ui -> 'ui', assets/ 바로 밑 파일 -> 'assets'). 오디오(ogg·mp3)는 확장자별로 나눈다
// (브라우저가 쓰는 포맷만 받게): 'sfx.ogg', 'sfx.mp3'. BGM은 곡마다 따로('bgm-bgm_title.ogg'). config/·src/config/*.json은 'config' 하나.
// 사용: node tools/pack-itch.mjs [dist-itch]
import { readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync, statSync, existsSync } from 'node:fs';
import { join, relative, sep, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.json': 'application/json', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.txt': 'text/plain', '.wav': 'audio/wav' };
const ROOTS = ['assets', 'config', 'src/config'];

const listFiles = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => relative(dir, join(f.parentPath, f.name)).replaceAll(sep, '/'))
  .sort();

// 상대 경로(dist 기준) -> 팩 이름
export function packName(path) {
  if (!path.startsWith('assets/')) return 'config';
  const parts = path.split('/');
  const top = parts.length > 2 ? parts[1] : 'assets';
  const ext = extname(path).toLowerCase();
  if (ext !== '.ogg' && ext !== '.mp3') return top;
  // BGM(assets/audio)은 곡마다 1MB 안팎이라 곡 하나 = 팩 하나 - 첫 곡을 들으려고 전 곡(6MB+)을 받지 않게.
  return top === 'audio' ? `bgm-${parts.at(-1)}` : `${top}${ext}`;
}

// dir 안의 ROOTS 파일을 묶는다. 반환: { index, sizes: { 팩: 바이트 } }
export function pack(dir) {
  if (existsSync(join(dir, 'packs'))) throw new Error(`${dir}/packs가 이미 있음 - 두 번 묶으면 index가 비워진다(vite build부터 다시)`);
  const files = ROOTS.flatMap((r) => {
    try {
      return statSync(join(dir, r)).isDirectory() ? listFiles(join(dir, r)).map((f) => `${r}/${f}`) : [];
    } catch {
      return [];
    }
  });
  const groups = new Map();
  for (const f of files) {
    const n = packName(f);
    if (!groups.has(n)) groups.set(n, []);
    groups.get(n).push(f);
  }
  const index = {};
  const sizes = {};
  mkdirSync(join(dir, 'packs'), { recursive: true });
  for (const [name, list] of groups) {
    const bufs = [];
    let off = 0;
    for (const f of list) {
      const b = readFileSync(join(dir, f));
      index[f] = { pack: name, off, len: b.length, type: TYPES[extname(f).toLowerCase()] ?? 'application/octet-stream' };
      bufs.push(b);
      off += b.length;
    }
    writeFileSync(join(dir, 'packs', `${name}.bin`), Buffer.concat(bufs));
    sizes[name] = off;
  }
  writeFileSync(join(dir, 'packs', 'index.json'), JSON.stringify(index));
  for (const f of files) rmSync(join(dir, f));
  for (const r of ROOTS) rmSync(join(dir, r), { recursive: true, force: true }); // 남은 빈 폴더
  if (existsSync(join(dir, 'src')) && !readdirSync(join(dir, 'src')).length) rmSync(join(dir, 'src'), { recursive: true });
  return { index, sizes };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2] ?? 'dist-itch';
  const { index, sizes } = pack(dir);
  for (const [n, s] of Object.entries(sizes).sort((a, b) => b[1] - a[1])) console.log(`  ${n.padEnd(14)} ${(s / 1024).toFixed(0).padStart(7)} KB`);
  console.log(`묶음 ${Object.keys(sizes).length}개에 파일 ${Object.keys(index).length}개, dist 총 파일 ${listFiles(dir).length}개`);
}
