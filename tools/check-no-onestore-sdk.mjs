// 원스토어 웹 SDK가 다른 빌드에 섞이지 않았는지(docs/onestore-web.md §2). 사용: node tools/check-no-onestore-sdk.mjs [dist]
// build:web·android·onestore·ios 마지막 단계. SDK import는 vite.config.js onestoreSdkScript가 onestore-web 빌드에만 넣는다.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] ?? 'dist';
const hits = readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && /\.(js|html)$/.test(f.name) && !join(f.parentPath, f.name).includes(`${join(dir, 'assets')}`))
  .map((f) => join(f.parentPath, f.name))
  .filter((p) => /h5sdk\.onestore\.net|__onestoreCreateSDK|onestore-h5-sdk/.test(readFileSync(p, 'utf8')));
if (hits.length) {
  console.error(`check-no-onestore-sdk: ${dir}에 원스토어 웹 SDK가 들어갔어요\n${hits.join('\n')}`);
  process.exit(1);
}
console.log(`check-no-onestore-sdk: ${dir} OK`);
