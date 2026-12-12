// Gem Guardians 데스크탑(Electron) 메인 프로세스 - docs/desktop.md 4장·9장. 창 하나·JS 하나로 두 모드를 오간다:
// 세로 모드(마을) = 405x720 불투명 화면 + 렌더러가 그린 제목줄, 스트립 모드(전투) = 작업표시줄 바로 위 투명·항상 위·클릭 통과 창.
// Electron은 실행 중에 투명 여부를 못 바꾸므로 처음부터 투명·테두리 없는 창으로 만든다(창을 새로 만들면 게임 상태가 날아간다).
const { app, BrowserWindow, Menu, Tray, globalShortcut, ipcMain, nativeImage, net, protocol, screen, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const L = require('./layout.cjs');

const DEV_URL = process.env.GG_DEV_URL || '';
const APP_ORIGIN = 'app://gg';
const APP_DIR = path.join(__dirname, 'app');

// file:// 대신 app://gg/ - localStorage 출처가 고정되고 config JSON fetch가 그대로 된다. ready 전에 등록해야 한다.
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let win = null;
  let tray = null;
  let mode = 'portrait'; // 'portrait' | 'strip'
  let stripHidden = false;
  let panelExpanded = false; // 팝업 동안 패널을 위로 펼침(렌더러가 gg:panelExpand로 알림, 저장 안 함)
  let quitting = false;
  const shortcutsOk = { panel: false, hide: false };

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

  // ---- 저장 파일(userData): window.json = 세로 창 위치, desktop-settings.json = 설정 ----
  const userFile = (name) => path.join(app.getPath('userData'), name);
  const readJson = (name) => {
    try {
      return JSON.parse(fs.readFileSync(userFile(name), 'utf8'));
    } catch {
      return null; // 첫 실행·깨진 파일
    }
  };
  const writeJson = (name, v) => {
    try {
      fs.writeFileSync(userFile(name), JSON.stringify(v));
    } catch (e) {
      console.warn(`[${name}]`, e);
    }
  };

  // 설정 키와 허용 값. 렌더러(setSetting)에서 오는 값은 여기서만 검사한다.
  const SETTINGS = {
    position: { def: 'center', ok: (v) => ['center', 'left', 'right'].includes(v) },
    panelSide: { def: 'right', ok: (v) => ['right', 'left'].includes(v) },
    displayId: { def: null, ok: (v) => v === null || Number.isInteger(v) },
    raise: { def: 0, ok: (v) => Number.isInteger(v) && v >= 0 && v <= 200 },
    panelCollapsed: { def: false, ok: (v) => typeof v === 'boolean' },
    portraitSize: { def: 'small', ok: (v) => ['small', 'medium', 'large'].includes(v) },
  };
  const settings = Object.fromEntries(Object.entries(SETTINGS).map(([k, { def }]) => [k, def]));
  const savedSettings = readJson('desktop-settings.json') ?? {};
  for (const k of Object.keys(SETTINGS)) if (SETTINGS[k].ok(savedSettings[k])) settings[k] = savedSettings[k];
  function setSetting(k, v) {
    if (!SETTINGS[k]?.ok(v)) return false;
    settings[k] = v;
    writeJson('desktop-settings.json', settings);
    if (k === 'portraitSize') applyPortrait(false);
    else if (mode === 'strip') applyStrip();
    rebuildTray();
    return true;
  }

  let portraitPos = readJson('window.json'); // {x, y} (D0 파일이면 width·height도 있지만 크기는 설정이 정한다)
  if (!Number.isFinite(portraitPos?.x) || !Number.isFinite(portraitPos?.y)) portraitPos = null;
  const savePortraitPos = () => portraitPos && writeJson('window.json', portraitPos);

  const send = (ch, v) => win && !win.isDestroyed() && win.webContents.send(ch, v);
  let lastLayout = null;
  const sendLayout = (layout) => send('gg:layout', (lastLayout = layout));

  // ---- 모드 ----
  function applyPortrait(focus = true) {
    if (!win) return;
    const displays = screen.getAllDisplays();
    const wa = (portraitPos ? screen.getDisplayNearestPoint(portraitPos) : screen.getPrimaryDisplay()).workArea;
    const size = L.portraitSize(settings.portraitSize, wa);
    let b = portraitPos ? L.clampInto({ ...portraitPos, ...size }, wa) : null;
    if (!b || !L.onScreen(displays, b)) {
      const wa = screen.getPrimaryDisplay().workArea;
      b = { x: wa.x + Math.round((wa.width - size.width) / 2), y: wa.y + Math.round((wa.height - size.height) / 2), ...size };
    }
    win.setIgnoreMouseEvents(false);
    win.setAlwaysOnTop(false);
    win.setSkipTaskbar(false);
    win.setFocusable(true);
    win.setBounds(b);
    portraitPos = { x: b.x, y: b.y };
    if (focus) {
      win.show();
      win.focus();
    }
    sendLayout({ mode: 'portrait', size: settings.portraitSize, titleH: L.TITLE_H });
  }

  function applyStrip() {
    if (!win) return;
    const d = L.pickDisplay(screen.getAllDisplays(), screen.getPrimaryDisplay(), settings.displayId);
    const { bounds, layout } = L.stripLayout(d, settings, panelExpanded);
    win.setBounds(bounds);
    sendLayout(layout);
  }

  function setMode(next) {
    if (!win || (next !== 'portrait' && next !== 'strip')) return;
    if (next === mode) return void (next === 'strip' ? applyStrip() : applyPortrait());
    mode = next;
    panelExpanded = false;
    if (mode === 'strip') {
      savePortraitPos();
      stripHidden = false;
      // 포커스를 뺏지 않는 창: 메모장에 쓰다가 퍼즐을 눌러도 입력이 메모장에 남게.
      win.setFocusable(false);
      win.setSkipTaskbar(true);
      win.setAlwaysOnTop(true, 'floating');
      win.setIgnoreMouseEvents(true, { forward: true }); // 기본은 통과, 렌더러가 그림 위에서만 받기로 바꾼다
      applyStrip();
      win.showInactive();
    } else {
      applyPortrait();
    }
    rebuildTray();
  }

  function setStripHidden(h) {
    if (!win || mode !== 'strip') return;
    stripHidden = h;
    if (h) win.hide();
    else win.showInactive();
    rebuildTray();
  }
  const togglePanel = () => setSetting('panelCollapsed', !settings.panelCollapsed);
  const toggleStrip = () => setStripHidden(!stripHidden);

  // ---- 트레이 ----
  function appIcon() {
    const p = [path.join(APP_DIR, 'icon.png'), path.join(__dirname, '..', 'public', 'icons', 'icon-192.png')].find((f) => fs.existsSync(f));
    return p ? nativeImage.createFromPath(p) : nativeImage.createEmpty();
  }
  function rebuildTray() {
    if (!tray) return;
    const radio = (label, key, value) => ({ label, type: 'radio', checked: settings[key] === value, click: () => setSetting(key, value) });
    const na = ' (단축키 사용 불가)';
    const primary = screen.getPrimaryDisplay();
    const strip = mode === 'strip';
    tray.setContextMenu(Menu.buildFromTemplate([
      // 스트립 진입은 게임의 "플레이"(D2). 트레이 진입은 개발(vite dev)에서만 남긴다.
      strip ? { label: '마을(세로 모드)로', click: () => setMode('portrait') } : { label: '스트립 모드(테스트)', visible: !!DEV_URL, click: () => setMode('strip') },
      { label: `퍼즐 패널 ${settings.panelCollapsed ? '펴기' : '접기'}${shortcutsOk.panel ? '\tCtrl+Shift+G' : na}`, click: togglePanel },
      { label: `스트립 ${stripHidden ? '보이기' : '숨기기'}${shortcutsOk.hide ? '\tCtrl+Shift+H' : na}`, enabled: strip, click: toggleStrip },
      { type: 'separator' },
      { label: '위치', submenu: [radio('가운데', 'position', 'center'), radio('왼쪽', 'position', 'left'), radio('오른쪽', 'position', 'right')] },
      { label: '퍼즐 위치', submenu: [radio('오른쪽', 'panelSide', 'right'), radio('왼쪽', 'panelSide', 'left')] },
      {
        label: '모니터',
        submenu: screen.getAllDisplays().map((d, i) => ({
          label: `${i + 1}: ${d.size.width}x${d.size.height} ${Math.round(d.scaleFactor * 100)}%${d.id === primary.id ? ' (주)' : ''}`,
          type: 'radio',
          checked: L.pickDisplay(screen.getAllDisplays(), primary, settings.displayId).id === d.id,
          click: () => setSetting('displayId', d.id === primary.id ? null : d.id),
        })),
      },
      { label: '위로 올리기', submenu: [0, 24, 48].map((v) => radio(`${v}px`, 'raise', v)) },
      { type: 'separator' },
      { label: '종료', click: () => app.quit() },
    ]));
  }
  function createTray() {
    tray = new Tray(appIcon().resize({ width: 16, height: 16 }));
    tray.setToolTip('Gem Guardians');
    // 왼쪽 클릭 = 스트립 보이기/숨기기(세로 모드에선 창을 앞으로).
    tray.on('click', () => {
      if (mode === 'strip') toggleStrip();
      else if (win) {
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
      }
    });
    rebuildTray();
  }

  // 모니터 추가·제거·배율/작업 영역 변경: 다시 배치. 떼어 낸 모니터를 고른 상태면 pickDisplay가 주 모니터로.
  function relayout() {
    if (mode === 'strip') applyStrip();
    else if (win && portraitPos && !L.onScreen(screen.getAllDisplays(), { ...portraitPos, ...win.getBounds() })) {
      portraitPos = null;
      applyPortrait(false);
    }
    rebuildTray();
  }

  function createWindow() {
    win = new BrowserWindow({
      width: 405,
      height: 720 + L.TITLE_H,
      show: false,
      transparent: true,
      frame: false,
      resizable: false, // 투명 창의 가장자리 크기 조절은 Windows에서 불안정 - 제목줄 버튼 3단계
      maximizable: false,
      hasShadow: false,
      backgroundColor: '#00000000',
      title: 'Gem Guardians',
      icon: appIcon(),
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        additionalArguments: [`--gg-version=${app.getVersion()}`, `--gg-dev=${DEV_URL ? 1 : 0}`],
      },
    });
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
        if (input.type === 'keyDown' && input.key === 'F12') wc.toggleDevTools({ mode: 'detach' });
      });
    }
    wc.on('did-finish-load', () => lastLayout && send('gg:layout', lastLayout)); // 새로고침 뒤에도 지금 모드

    win.on('minimize', () => send('gg:pause'));
    win.on('hide', () => send('gg:pause'));
    win.on('restore', () => send('gg:resume'));
    win.on('show', () => send('gg:resume'));
    win.on('move', () => {
      if (mode === 'portrait' && !win.isMinimized()) {
        const b = win.getBounds();
        portraitPos = { x: b.x, y: b.y };
      }
    });
    // X(제목줄 닫기)도 before-quit의 저장 흐름을 타게 한다(창이 먼저 닫히면 pause를 보낼 곳이 없다).
    win.on('close', (e) => {
      if (mode === 'portrait') savePortraitPos();
      if (!quitting) {
        e.preventDefault();
        app.quit();
      }
    });
    win.on('closed', () => (win = null));

    applyPortrait(false);
    win.once('ready-to-show', () => {
      win.show();
      win.focus();
    });
    win.loadURL(DEV_URL || `${APP_ORIGIN}/index.html`);
  }

  // ---- IPC(preload.cjs ggDesktop) ----
  ipcMain.on('gg:quit', () => app.quit());
  ipcMain.on('gg:minimize', () => win?.minimize());
  ipcMain.on('gg:open', (_e, url) => {
    if (typeof url === 'string' && /^https:\/\//i.test(url)) shell.openExternal(url);
  });
  ipcMain.on('gg:mode', (_e, m) => setMode(m));
  ipcMain.on('gg:panelExpand', (_e, on) => {
    if (mode !== 'strip' || panelExpanded === !!on) return;
    panelExpanded = !!on;
    applyStrip();
  });
  ipcMain.on('gg:clickThrough', (_e, through) => {
    if (win && mode === 'strip') win.setIgnoreMouseEvents(!!through, { forward: true });
  });
  ipcMain.handle('gg:getSettings', () => ({ ...settings }));
  ipcMain.handle('gg:setSetting', (_e, k, v) => setSetting(k, v));

  // 종료 직전: 렌더러에 pause(저장 flush)를 보내고 답을 최대 1초 기다린 뒤, localStorage를 디스크에 쓰고 끈다.
  app.on('before-quit', (e) => {
    if (quitting || !win) return;
    e.preventDefault();
    quitting = true;
    if (mode === 'portrait') savePortraitPos();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      session.defaultSession.flushStorageData();
      app.quit();
    };
    ipcMain.once('gg:paused', finish);
    setTimeout(finish, 1000);
    send('gg:pause');
  });
  app.on('will-quit', () => globalShortcut.unregisterAll());

  app.on('second-instance', () => {
    if (!win) return;
    if (mode === 'strip') return setStripHidden(false);
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    protocol.handle('app', serveApp);
    createWindow();
    // 다른 앱이 쓰고 있으면 register가 false - 조용히 넘어가고 트레이 메뉴에 표시.
    shortcutsOk.panel = globalShortcut.register('CommandOrControl+Shift+G', togglePanel);
    shortcutsOk.hide = globalShortcut.register('CommandOrControl+Shift+H', toggleStrip);
    createTray();
    for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(ev, relayout);
  });
  app.on('window-all-closed', () => app.quit());
}
