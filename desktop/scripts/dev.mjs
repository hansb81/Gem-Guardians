// npm run dev:desktop - vite dev 서버(--mode desktop)를 띄우고 Electron이 그 주소(GG_DEV_URL)를 연다. Electron이 닫히면 서버도 끈다.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../../', import.meta.url));
const desktopDir = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root); // vite.config.js가 상대 경로(assets/, config/)를 쓴다
const electron = createRequire(import.meta.url)('electron'); // desktop/node_modules - 없으면 npm --prefix desktop install

const server = await createServer({ root, mode: 'desktop', configFile: `${root}vite.config.js` });
await server.listen();
const url = server.resolvedUrls.local[0];
server.printUrls();

const child = spawn(electron, [desktopDir], { stdio: 'inherit', env: { ...process.env, GG_DEV_URL: url } });
child.on('exit', async (code) => {
  await server.close();
  process.exit(code ?? 0);
});
