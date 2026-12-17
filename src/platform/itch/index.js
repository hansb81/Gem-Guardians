// itch.io HTML5 어댑터(docs/itch.md) - 웹 어댑터 그대로 + 다른 점만. 서버는 빌드에서 꺼져 있다(vite.config.js serverOffFiles).
// 게임은 itch 공용 CDN origin의 iframe에서 돈다 - 그 origin의 localStorage를 모든 itch 게임이 같이 쓴다.
import { createPlatform } from '../interface.js';
import web, { randomId } from '../web/index.js';
import { initPacks } from './packs.js';

// 모든 키 앞에 붙인다 - 다른 게임의 'dataEpoch'·'locale'과 섞이면 initStorage가 남의 키를 지우거나 남이 우리 세이브를 지운다.
export const KEY_PREFIX = 'gg.';
const prefixed = (s) => ({
  get: (key) => s.get(KEY_PREFIX + key),
  set: (key, str) => s.set(KEY_PREFIX + key, str),
  remove: (key) => s.remove(KEY_PREFIX + key),
});
const storage = prefixed(web.storage);

export default createPlatform({
  ...web,
  id: 'itch',
  init: initPacks,
  caps: {
    ...web.caps,
    iap: false, ads: false, banner: false, rewarded: false, leaderboard: false, coupon: false, inAppReview: false, notifications: false,
    backButton: false, exit: false,
    login: [], // iframe 안에서는 Google OAuth 리다이렉트가 막힌다 - 계정 연결 줄을 숨긴다.
    externalLinks: true,
    storeLinks: null, // 다른 마켓 링크·"평가하기" 없음
  },
  auth: { providers: [], redirect: false },
  storage,
  session: prefixed(web.session),
  identity: {
    async getUserId() {
      let id = await storage.get('platformUserId');
      if (!id) {
        id = randomId();
        await storage.set('platformUserId', id);
      }
      return id;
    },
  },
  links: {
    // noopener를 주면 window.open이 성공해도 null이라 막힘을 알 수 없다 - 열고 나서 opener를 끊는다.
    open(url) {
      const w = window.open(url, '_blank');
      if (!w) return false; // iframe 팝업 차단 - 호출부가 글로 보여 준다
      w.opener = null;
      return true;
    },
  },
});
