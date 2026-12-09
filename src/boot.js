// 입구: 마켓 어댑터와 저장 캐시를 먼저 준비한 뒤 게임(main.js)을 불러온다 - playerState/audio가
// 모듈을 읽는 순간 저장값을 동기로 읽기 때문(src/platform/storage.js).
import { initPlatform, platform, DEV_MODE, DEV_ALLOWED, PLATFORM_ID } from './platform/index.js';
import { initStorage, storage } from './platform/storage.js';

// 진단 빌드(DIAG=1)만: 원인 찾기 모드(main.js 진단 표시의 mode 버튼) - off(보통) | plain(자동 복구 끔) | nocache | nosound | dpr3(iOS도 배율 3·캐시 켬 = 예전) | nopixel.
// 다른 모듈이 읽기 전에 정한다. 릴리스 번들엔 이 줄이 없다.
// eslint-disable-next-line no-undef
if (typeof __DIAG__ !== 'undefined' && __DIAG__) globalThis.__diagMode = /diag=(\w+)/.exec(location.hash)?.[1] || 'off'; // 주소 #diag=모드(새로 고침에만 남으면 됨)

initPlatform({ dev: DEV_MODE })
  .catch((e) => console.error('[platform]', e)) // 어댑터 실패 - no-op 기본값으로 계속.
  .then(() => initStorage(platform.storage))
  .catch((e) => console.error('[storage]', e))
  .then(() => {
    platform.lifecycle.onPause(() => storage.flush());
    return import('./main.js');
  });

// 오프라인 실행·다음 실행 때 업데이트(public/sw.js) - 웹 프로덕션 빌드만. 첫 로딩과 겹치지 않게 load 뒤에.
if (PLATFORM_ID === 'web' && !DEV_ALLOWED && 'serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch((e) => console.warn('[sw]', e)));
}
