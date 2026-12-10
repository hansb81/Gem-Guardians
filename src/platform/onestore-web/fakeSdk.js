// 개발용 가짜 원스토어 Web SDK(vite dev에서 원스토어 앱 밖일 때만 - 프로덕션 번들엔 없다). 모양은 문서(docs/onestore-web.md §4)와 같게.
// 시험 훅 window.__onestoreFake: emit('pause'|'resume'|'exit', ev), back() = onBackPressed 반환값, progress[] / started / quits / deeplinks.
// ?osPlayer=… = playerId(기본 고정값 - 로컬 데이터를 지우고 다시 열어도 같은 원스토어 사용자로).
// window.__onestoreFakeIap(테스트가 페이지 로드 전에 넣음)이 있으면 sdk.iap로 쓴다 - 없으면 결제 없음(예전 그대로).
export function createFakeSdk() {
  const handlers = { pause: [], resume: [], exit: [] };
  let back = null;
  const q = new URLSearchParams(location.search);
  const hook = {
    progress: [],
    started: 0,
    quits: 0,
    deeplinks: [],
    emit: (name, ev = {}) => handlers[name]?.forEach((fn) => fn(ev)),
    back: () => (back ? back() : false),
  };
  window.__onestoreFake = hook;
  return {
    on: (name, fn) => handlers[name]?.push(fn),
    onBackPressed: (fn) => (back = fn),
    initializeAsync: async () => ({
      playerId: q.get('osPlayer') || 'dev-onestore-player',
      locale: navigator.language || 'ko-KR',
      ringerSilent: q.get('silent') === '1',
      safeArea: Object.freeze({ top: 0, bottom: 0, left: 0, right: 0 }),
    }),
    iap: window.__onestoreFakeIap,
    setLoadingProgress: (n) => hook.progress.push(n),
    startGameAsync: async () => void hook.started++,
    quit: () => void hook.quits++,
    openDeeplink: async (url) => {
      hook.deeplinks.push(url);
      throw Object.assign(new Error('fake: no allowlist'), { reason: 'invalid_params' });
    },
  };
}
