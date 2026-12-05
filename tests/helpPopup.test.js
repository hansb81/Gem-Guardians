// 도움말 팝업: 모든 쪽이 예외 없이 그려진다(아이콘 띠 쪽 포함). 2026-12-05 줄이 잘못 들어가 팝업이 죽은 적이 있다.
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.Image ??= class {}; // MainMenuScreen 생성자가 배경 폴백을 로드한다 - Node엔 Image가 없다.
const { MainMenuScreen } = await import('../src/render/mainMenuScreen.js');
const { t } = await import('../src/config/i18n.js');

test('도움말: 모든 쪽을 그려도 예외가 없고, 아이콘 띠가 있으면 문단마다 한 칸씩 그린다', () => {
  const m = new MainMenuScreen();
  m._transform = { offsetX: 0, offsetY: 0, k: 1 };
  let draws = 0;
  const ctx = new Proxy({}, { get: (o, k) => (k === 'measureText' ? () => ({ width: 10 }) : k === 'drawImage' ? () => draws++ : o[k] ?? (() => {})), set: (o, k, v) => ((o[k] = v), true) });
  m._helpImage = () => ({ img: { width: 10, height: 50 } }); // 그림은 로드된 것으로(띠 5칸)
  const pages = t('menu.help.pages');
  for (let i = 0; i < pages.length; i++) {
    m._helpPage = i;
    draws = 0;
    assert.doesNotThrow(() => m._drawHelpPopup(ctx, [0, 0, 480, 820]), pages[i].title);
    if (pages[i].icons) assert.ok(draws >= 5, '아이콘 5칸');
  }
});
