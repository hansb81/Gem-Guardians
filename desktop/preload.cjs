// 렌더러에 주는 최소 API(docs/desktop.md D0). Node·ipcRenderer는 그대로 내보내지 않는다.
const { contextBridge, ipcRenderer } = require('electron');

const arg = (name) => process.argv.find((a) => a.startsWith(`--gg-${name}=`))?.split('=')[1] ?? '';
const pauseCbs = [];
const resumeCbs = [];
const run = (list) => list.forEach((cb) => {
  try {
    cb();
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

contextBridge.exposeInMainWorld('ggDesktop', {
  onPause: (cb) => void pauseCbs.push(cb),
  onResume: (cb) => void resumeCbs.push(cb),
  quit: () => ipcRenderer.send('gg:quit'),
  openExternal: (url) => /^https:\/\//i.test(String(url)) && ipcRenderer.send('gg:open', String(url)),
  version: arg('version'),
  isDev: arg('dev') === '1',
});
