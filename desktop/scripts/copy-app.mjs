// build:desktop - 웹 빌드(dist-desktop/)를 Electron이 묶을 desktop/app/으로 복사(이전 내용은 지운다).
import { cpSync, existsSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const src = `${root}dist-desktop`;
const dst = `${root}desktop/app`;
if (!existsSync(`${src}/index.html`)) throw new Error('dist-desktop/index.html 없음 - npm run build:desktop-web 먼저');
rmSync(dst, { recursive: true, force: true });
cpSync(src, dst, { recursive: true });
cpSync(`${root}public/icons/icon-192.png`, `${dst}/icon.png`); // 창·트레이 아이콘(트레이는 main이 16px로 줄임 - 전용 ico는 나중에)
console.log(`copied ${src} -> ${dst}`);
