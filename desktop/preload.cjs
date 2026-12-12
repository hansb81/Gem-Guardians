// 렌더러에 주는 최소 API(docs/desktop.md 9장). Node·ipcRenderer는 그대로 내보내지 않는다.
const { contextBridge, ipcRenderer } = require('electron');

const arg = (name) => process.argv.find((a) => a.startsWith(`--gg-${name}=`))?.split('=')[1] ?? '';
const pauseCbs = [];
const resumeCbs = [];
const layoutCbs = [];
let lastLayout = null; // 콜백을 늦게 등록해도 지금 모드를 바로 받게
const run = (list, v) => list.forEach((cb) => {
  try {
    cb(v);
  } catch (e) {
    console.error('[ggDesktop]', e);
  }
});

// main이 pause를 보내면 콜백(저장 flush)을 다 돌린 뒤 알린다 - 종료 때 main은 이 답(최대 1초)을 기다렸다가 끈다.
ipcRenderer.on('gg:pause', () => {
  run(pauseCbs);
  ipcRenderer.send('gg:paused');
});
ipcRenderer.on('gg:resume', () => run(resumeCbs));
ipcRenderer.on('gg:layout', (_e, layout) => run(layoutCbs, (lastLayout = layout)));

contextBridge.exposeInMainWorld('ggDesktop', {
  onPause: (cb) => void pauseCbs.push(cb),
  onResume: (cb) => void resumeCbs.push(cb),
  quit: () => ipcRenderer.send('gg:quit'),
  minimize: () => ipcRenderer.send('gg:minimize'),
  openExternal: (url) => /^https:\/\//i.test(String(url)) && ipcRenderer.send('gg:open', String(url)),
  // 모드·배치(D1): main이 창을 바꾼 뒤 onLayout으로 { mode, stripRect, panelRect, tabRect, collapsed, headroom, taskbarEdge, autoHide, scaleFactor }
  // 또는 { mode:'portrait', size, titleH }를 보낸다.
  setMode: (m) => ipcRenderer.send('gg:mode', String(m)),
  onLayout: (cb) => {
    layoutCbs.push(cb);
    if (lastLayout) cb(lastLayout);
  },
  setClickThrough: (through) => ipcRenderer.send('gg:clickThrough', !!through),
  setPanelExpanded: (on) => ipcRenderer.send('gg:panelExpand', !!on), // 팝업 동안 패널을 위로 펼침(D2)
  getSettings: () => ipcRenderer.invoke('gg:getSettings'),
  setSetting: (key, value) => ipcRenderer.invoke('gg:setSetting', String(key), value),
  version: arg('version'),
  isDev: arg('dev') === '1',
});
