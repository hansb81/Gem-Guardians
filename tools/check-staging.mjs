// 스테이징 빌드 검사(docs/rebirth.md 11장 4번, npm run build:staging 마지막 단계): 결과물 어디에도 라이브 서버 주소·키가 없고
// (config/server.json의 url·프로젝트 ref·anonKey·googleWebClientId를 그대로 찾는다), 서버는 꺼짐·환생은 켜짐이어야 한다. 하나라도 틀리면 실패.
// 사용: node tools/check-staging.mjs [dist-staging]
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] ?? 'dist-staging';
const live = JSON.parse(readFileSync('config/server.json', 'utf8'));
const ref = new URL(live.url).hostname.split('.')[0];
// 'supabase.co' 같은 일반 도메인은 안 본다 - supabase-js의 허용 도메인 목록·개인정보처리방침 본문에 원래 있다.
const needles = [live.url, ref, live.anonKey, live.googleWebClientId].filter(Boolean);
let bad = 0, files = 0;
for (const f of readdirSync(dir, { recursive: true })) {
  const p = join(dir, f);
  if (!statSync(p).isFile()) continue;
  files++;
  const text = readFileSync(p).toString('latin1'); // 바이너리도 그대로 훑는다(ASCII 문자열만 찾음)
  for (const n of needles) if (text.includes(n)) (bad++, console.error(`라이브 값 발견: ${f}: ${n.slice(0, 24)}...`));
}
const server = JSON.parse(readFileSync(join(dir, 'config/server.json'), 'utf8'));
const rebirth = JSON.parse(readFileSync(join(dir, 'config/rebirth.json'), 'utf8'));
if (server.enabled !== false || server.url) (bad++, console.error('스테이징 server.json이 꺼져 있지 않음'));
if (rebirth.enabled !== true) (bad++, console.error('스테이징 rebirth.json enabled가 true가 아님'));
if (JSON.parse(readFileSync('config/rebirth.json', 'utf8')).enabled !== false) (bad++, console.error('레포 config/rebirth.json enabled가 false가 아님'));
if (bad) process.exit(1);
console.log(`스테이징 검사 통과: ${files}개 파일에 라이브 서버 값(${needles.length}종) 없음, 서버 꺼짐, 환생 켜짐`);
