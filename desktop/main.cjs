// Gem Guardians 데스크탑(Electron) 메인 프로세스 - docs/desktop.md D0. 창 하나에 웹 빌드(dist-desktop -> desktop/app)를 띄운다.
const { app, BrowserWindow, Menu, ipcMain, net, protocol, screen, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const DEV_URL = process.env.GG_DEV_URL || '';
const APP_ORIGIN = 'app://gg';
const APP_DIR = path.join(__dirname, 'app');
const SIZE = { width: 405, height: 720, minWidth: 360, minHeight: 640 };

// file:// 대신 app://gg/ - localStorage 출처가 고정되고 config JSON fetch가 그대로 된다. ready 전에 등록해야 한다.
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let win = null;
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });

  // CSP: 스크립트는 자기 파일만(eval 금지), 연결은 자기 + config/server.json의 서버 주소만. 스타일 inline은 domInput의 <style>·style 속성용.
  function serverOrigin() {
    try {
      const s = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'config', 'server.json'), 'utf8'));
      return s.enabled && s.url ? new URL(s.url).origin : '';
    } catch {
      return '';
    }
  }
  const CSP = [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data:", "font-src 'self' data:",
    "media-src 'self' data: blob:", `connect-src 'self' ${serverOrigin()}`.trim(), "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'",
  ].join('; ');

  // app://gg/<경로> -> desktop/app/<경로>. 폴더 밖(..)으로 나가는 요청은 거부.
  async function serveApp(req) {
    const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.resolve(APP_DIR, rel);
    const inside = path.relative(APP_DIR, file);
    if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) return new Response('forbidden', { status: 403 });
    const res = await net.fetch(pathToFileURL(file).toString());
    const headers = new Headers(res.headers);
    headers.set('Content-Security-Policy', CSP);
    return new Response(res.body, { status: res.status, headers });
  }

  // 창 위치·크기 기억(userData/window.json). 저장된 창 가운데가 어느 화면에도 없으면 버리고 가운데로.
  const STATE_FILE = path.join(app.getPath('userData'), 'window.json');
  function loadBounds() {
    try {
      const b = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
      if (![b.x, b.y, b.width, b.height].every(Number.isFinite)) return null;
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      const onScreen = screen.getAllDisplays().some(({ workArea: a }) => cx >= a.x && cx < a.x + a.width && cy >= a.y && cy < a.y + a.height);
      return onScreen ? { x: b.x, y: b.y, width: Math.max(b.width, SIZE.minWidth), height: Math.max(b.height, SIZE.minHeight) } : null;
    } catch {
      return null; // 첫 실행·깨진 파일
    }
  }
  // useContentSize라 창 테두리 말고 내용 크기를 저장한다(테두리 포함 크기를 넣으면 실행할 때마다 커진다). 최대화·최소화 중 값은 버린다.
  let lastBounds = null;
  const trackBounds = () => {
    if (!win.isMaximized() && !win.isMinimized() && !win.isFullScreen()) lastBounds = win.getContentBounds();
  };
  function saveBounds() {
    if (!lastBounds) return;
    try {
      fs.writeFileSync(STATE_FILE, JSON.stringify(lastBounds));
    } catch (e) {
      console.warn('[window.json]', e);
    }
  }

  function createWindow() {
    win = new BrowserWindow({
      ...SIZE,
      useContentSize: true,
      backgroundColor: '#0d0a10',
      autoHideMenuBar: true,
      title: 'Gem Guardians',
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        additionalArguments: [`--gg-version=${app.getVersion()}`, `--gg-dev=${DEV_URL ? 1 : 0}`],
      },
    });
    const saved = loadBounds();
    if (saved) win.setContentBounds(saved); // 생성자 x/y는 창 테두리 기준이라 내용 기준 값은 여기서 넣는다
    const wc = win.webContents;

    // 새 창은 https만 기본 브라우저로, 나머지는 막는다. 페이지 이동은 게임 출처 안에서만.
    wc.setWindowOpenHandler(({ url }) => {
      if (/^https:\/\//i.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    const allowed = (url) => url.startsWith(`${APP_ORIGIN}/`) || (DEV_URL && url.startsWith(new URL(DEV_URL).origin));
    wc.on('will-navigate', (e, url) => {
      if (!allowed(url)) e.preventDefault();
    });
    if (DEV_URL) {
      wc.on('before-input-event', (e, input) => {
        if (input.type === 'keyDown' && input.key === 'F12') wc.toggleDevTools();
      });
    }

    const pause = () => wc.send('gg:pause');
    const resume = () => wc.send('gg:resume');
    win.on('minimize', pause);
    win.on('hide', pause);
    win.on('restore', resume);
    win.on('show', resume);
    // X 버튼도 before-quit의 저장 흐름을 타게 한다(창이 먼저 닫히면 pause를 보낼 곳이 없다).
    win.on('close', (e) => {
      saveBounds();
      if (!quitting) {
        e.preventDefault();
        app.quit();
      }
    });
    win.on('resize', trackBounds);
    win.on('move', trackBounds);
    trackBounds();
    win.on('closed', () => (win = null));

    win.loadURL(DEV_URL || `${APP_ORIGIN}/index.html`);
  }

  ipcMain.on('gg:quit', () => app.quit());
  ipcMain.on('gg:open', (_e, url) => {
    if (typeof url === 'string' && /^https:\/\//i.test(url)) shell.openExternal(url);
  });

  // 종료 직전: 렌더러에 pause(저장 flush)를 보내고 답을 최대 1초 기다린 뒤, localStorage를 디스크에 쓰고 끈다.
  let quitting = false;
  app.on('before-quit', (e) => {
    if (quitting || !win) return;
    e.preventDefault();
    quitting = true;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      session.defaultSession.flushStorageData();
      app.quit();
    };
    ipcMain.once('gg:paused', finish);
    setTimeout(finish, 1000);
    win.webContents.send('gg:pause');
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    protocol.handle('app', serveApp);
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
