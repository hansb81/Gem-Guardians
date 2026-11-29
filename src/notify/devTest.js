// 알림 테스트 버튼(docs/notifications.md §9-7) - vite dev 또는 NOTIFY_TEST=1 빌드에서만 불린다(notify.js __NOTIFY_TEST__).
// 종류마다 1개씩 1분 간격으로 예약 - 기기에서 모양·아이콘·탭 이동 확인용. 디버그 전용이라 평범한 DOM 버튼.
import { platform } from '../platform/index.js';
import { t } from '../config/i18n.js';
import { planTestNotifications } from './plan.js';

export function mountNotifyTest(env) {
  const b = document.createElement('button');
  b.textContent = t('notify.test');
  b.style.cssText = 'position:fixed;left:4px;bottom:4px;z-index:9999;font:11px monospace;opacity:0.8';
  b.onclick = async () => {
    if ((await platform.notifications.getPermission()) !== 'granted' && (await platform.notifications.requestPermission()) !== 'granted') {
      env.toast('permission denied');
      return;
    }
    await platform.notifications.cancelAll();
    await platform.notifications.schedule(planTestNotifications(Date.now(), env.state().att?.streakBonus ?? null));
    env.toast('7 notifications: +1 ~ +7 min (go to background)');
  };
  document.body.appendChild(b);
}
