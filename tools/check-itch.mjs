// itch 업로드 검사 + ZIP(docs/itch.md, npm run build:itch 마지막 단계). itch 제한(파일 1,000개·전체 500MB·파일당 200MB·
// 경로 240자, 루트 index.html)과 서버 끔(라이브 supabase 주소·anon 키가 결과물에 없음 - check-staging.mjs와 같은 방식,
// 팩 .bin 안까지 훑는다)을 보고, 통과하면 <dir>.zip(루트에 index.html)을 만든다. 하나라도 틀리면 실패.
// 사용: node tools/check-itch.mjs [dist-itch]
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { deflateRawSync, crc32 } from 'node:zlib';
import { fileURLToPath } from 'node:url';

export const LIMITS = { files: 950, fileBytes: 200 * 1024 * 1024, totalBytes: 500 * 1024 * 1024, pathLen: 240 }; // 파일 수는 1,000에서 여유 50

export const listFiles = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => relative(dir, join(f.parentPath, f.name)).replaceAll(sep, '/'))
  .sort();

// needles = 결과물에 있으면 안 되는 문자열(라이브 서버 값). 반환: 오류 문장 목록(비면 통과)
export function checkItch(dir, needles = []) {
  const errors = [];
  const files = listFiles(dir);
  let total = 0;
  if (files.length > LIMITS.files) errors.push(`파일 ${files.length}개 > ${LIMITS.files}`);
  if (!files.includes('index.html')) errors.push('루트에 index.html 없음');
  for (const f of ['sw.js', 'manifest.webmanifest']) if (files.includes(f)) errors.push(`${f} 있음(웹 전용)`);
  for (const f of files) {
    const buf = readFileSync(join(dir, f));
    total += buf.length;
    if (buf.length >= LIMITS.fileBytes) errors.push(`${f}: ${buf.length} bytes >= 200MB`);
    if (f.length > LIMITS.pathLen) errors.push(`${f}: 경로 ${f.length}자 > ${LIMITS.pathLen}`);
    const text = buf.toString('latin1'); // 바이너리도 그대로 훑는다(ASCII 문자열만 찾음)
    for (const n of needles) if (text.includes(n)) errors.push(`라이브 서버 값 발견: ${f}: ${n.slice(0, 24)}...`);
  }
  if (total >= LIMITS.totalBytes) errors.push(`전체 ${total} bytes >= 500MB`);
  return { errors, files, total };
}

// 최소 ZIP(deflate, 64KB 넘는 주석·zip64 없음 - itch 한도 500MB 안이라 충분)
export function writeZip(dir, files, out) {
  const local = [];
  const central = [];
  let off = 0;
  for (const f of files) {
    const data = readFileSync(join(dir, f));
    const comp = deflateRawSync(data, { level: 9 });
    const name = Buffer.from(f, 'utf8');
    const crc = crc32(data);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8);
    h.writeUInt32LE(0x210000, 10); // 시각 1980-01-01 00:00 h.writeUInt32LE(crc, 14); h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(data.length, 22);
    h.writeUInt16LE(name.length, 26); h.writeUInt16LE(0, 28);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10);
    c.writeUInt32LE(0x210000, 12); c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(name.length, 28); c.writeUInt32LE(off, 42);
    local.push(h, name, comp);
    central.push(c, name);
    off += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  const zip = Buffer.concat([...local, cd, end]);
  writeFileSync(out, zip);
  return zip.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2] ?? 'dist-itch';
  const live = existsSync('config/server.json') ? JSON.parse(readFileSync('config/server.json', 'utf8')) : {};
  const ref = live.url ? new URL(live.url).hostname.split('.')[0] : null;
  const needles = [live.url, ref, live.anonKey, live.googleWebClientId].filter(Boolean);
  const { errors, files, total } = checkItch(dir, needles);
  if (errors.length) {
    for (const e of errors) console.error(e);
    process.exit(1);
  }
  const zipBytes = writeZip(dir, files, `${dir}.zip`);
  console.log(`itch 검사 통과: 파일 ${files.length}개, ${(total / 1048576).toFixed(1)}MB, 라이브 서버 값(${needles.length}종) 없음 -> ${dir}.zip ${(zipBytes / 1048576).toFixed(1)}MB`);
}
