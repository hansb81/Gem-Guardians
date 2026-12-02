// 설정 팝업 배치(묶음별 2열)와 설정 > 알림 팝업.
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.Image ??= class {};
const { MainMenuScreen } = await import('../src/render/mainMenuScreen.js');
const { platform } = await import('../src/platform/index.js');
const { notify } = await import('../src/notify/notify.js');
const { getLocale, setLocale, LOCALE_IDS } = await import('../src/config/i18n.js');
const { storage } = await import('../src/platform/storage.js');

function menu({ haptics, rate, push, account }) {
  platform.caps.haptics = haptics;
  platform.caps.storeLinks = rate ? 'play' : null;
  notify.on = push;
  const m = new MainMenuScreen();
  m._transform = { offsetX: 0, offsetY: 0, k: 1 };
  m.account = account ? { state: () => ({ kind: 'guest' }) } : null;
  m.popup = 'settings';
  return m;
}
const tap = (m, btn) => {
  const [x, y] = m._popupCardBasis();
  const [bx, by, bw, bh] = btn.rect;
  m.handlePointerDown(x + bx + bw / 2, y + by + bh / 2);
};

test('빌드마다 버튼이 카드 안에서 겹치지 않고, 카드가 화면(960)에 여유 있게 들어간다', () => {
  for (let bits = 0; bits < 16; bits++) {
    const m = menu({ haptics: bits & 1, rate: bits & 2, push: !!(bits & 4), account: bits & 8 });
    const { buttons, h } = m._settingsLayout();
    assert.ok(h <= 620, `높이 ${h}`);
    assert.equal(buttons.some((b) => b.id === 'rate'), !!(bits & 2));
    assert.equal(buttons.some((b) => b.id === 'notify'), !!(bits & 4));
    buttons.forEach((a, i) => {
      const [x, y, w, bh] = a.rect;
      assert.ok(x >= 40 && x + w <= 360 && y + bh < h);
      for (const b of buttons.slice(i + 1)) {
        const [x2, y2, w2, h2] = b.rect;
        assert.ok(x + w <= x2 || x2 + w2 <= x || y + bh <= y2 || y2 + h2 <= y, `${a.id}-${b.id}`);
      }
    });
  }
});

test('설정 > 알림 > 광고성 켜기 확인, X는 한 단계씩 돌아간다', () => {
  const m = menu({ haptics: true, rate: true, push: true, account: true });
  notify.perm = 'granted';
  tap(m, m._settingsButtons().find((b) => b.id === 'notify'));
  assert.equal(m.popup, 'notify');
  tap(m, m._notifyButtons().find((b) => b.id === 'pushAd'));
  assert.equal(m.popup, 'pushAdConfirm');
  assert.equal(m.closePopup(), true);
  assert.equal(m.popup, 'notify');
  notify.prefs.ad = true;
  tap(m, m._notifyButtons().find((b) => b.id === 'pushAd'));
  assert.equal(notify.prefs.ad, false, '끄기는 한 번에');
  assert.equal(m.closePopup(), true);
  assert.equal(m.popup, 'settings');
});

test('설정 > 언어: 고른 언어가 바로 적용·저장되고 팝업은 남는다, X는 설정으로', () => {
  const m = menu({ haptics: true, rate: true, push: true, account: true });
  tap(m, m._settingsButtons().find((b) => b.id === 'language'));
  assert.equal(m.popup, 'language');
  const h = m._popupCardBasis()[3];
  for (const id of [...LOCALE_IDS].reverse()) {
    tap(m, m._languageButtons().find((b) => b.locale === id));
    assert.equal(getLocale(), id);
    assert.equal(storage.load('locale'), id);
    assert.deepEqual(m._languageButtons().filter((b) => b.on).map((b) => b.locale), [id]);
    for (const { rect } of m._languageButtons()) assert.ok(rect[1] + rect[3] < h);
  }
  assert.equal(m.closePopup(), true);
  assert.equal(m.popup, 'settings');
  setLocale('ko');
});

test('권한을 안 물어봤으면 보상 알림은 꺼짐으로 보이고, 누르면 켜면서 권한을 묻는다', () => {
  const m = menu({ haptics: false, rate: false, push: true, account: false });
  let asked = 0;
  platform.notifications = { ...platform.notifications, requestPermission: async () => (asked++, 'granted') };
  notify.perm = 'prompt';
  notify.prefs.info = true;
  m.popup = 'notify';
  assert.equal(m._pushInfoOn(), false);
  tap(m, m._notifyButtons()[0]);
  assert.equal(notify.prefs.info, true);
  assert.equal(asked, 1);
});
