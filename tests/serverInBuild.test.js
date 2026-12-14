// 서버 없는 빌드(itch·스테이징: server.json enabled:false + url 없음)만 메뉴의 서버 기능을 숨긴다(docs/itch.md).
// 서버가 있는 빌드의 일시 오프라인은 지금 동작 그대로.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.Image ??= class {}; // MainMenuScreen 생성자가 배경 폴백을 로드한다
const { MainMenuScreen } = await import('../src/render/mainMenuScreen.js');
const { serverAvailableInBuild } = await import('../src/game/serverUi.js');
const MANIFEST = JSON.parse(readFileSync(new URL('../assets/menu/manifest.json', import.meta.url), 'utf8'));

test('serverAvailableInBuild: enabled:false + url 없음일 때만 false', () => {
  assert.equal(serverAvailableInBuild({ enabled: false, url: '' }), false);
  assert.equal(serverAvailableInBuild({ enabled: true, url: 'https://x.supabase.co' }), true);
  assert.equal(serverAvailableInBuild({ enabled: false, url: 'https://x.supabase.co' }), true); // 잠깐 끈 운영 설정 = 지금 동작
  assert.equal(serverAvailableInBuild(null), true); // 설정을 못 읽음(오프라인) = 지금 동작
});

function menu(serverInBuild) {
  const m = new MainMenuScreen();
  m.manifest = MANIFEST;
  m._transform = { offsetX: 0, offsetY: 0, k: 1 };
  m.missions = { badge: () => false, markSeen() {} };
  m.serverInBuild = serverInBuild;
  return m;
}

test('서버 있는 빌드: 출석·이벤트·우편 그대로, 원석 = 랭킹', () => {
  const m = menu(true);
  const L = m._layout();
  assert.ok(L.attendance && L.event && L.mail);
  const [x, y, w, h] = L.attendance;
  m.handlePointerDown(x + w / 2, y + h / 2);
  assert.equal(m.popup, 'attendance');
  m.popup = null;
  const [cx, cy, cw, ch] = m._crystal();
  m.handlePointerDown(cx + cw / 2, cy + ch / 2);
  assert.equal(m.handlePointerUp(cx + cw / 2, cy + ch / 2), 'openRanking');
});

test('서버 없는 빌드: 왼쪽 열은 임무만(맨 위 칸), 경쟁 줄 없음, 원석 = 안내 토스트', () => {
  const on = menu(true)._layout();
  const m = menu(false);
  const L = m._layout();
  assert.equal(L.attendance ?? L.event ?? L.mail, undefined);
  assert.deepEqual(L.missions, on.attendance);
  const [x, y, w, h] = L.missions;
  m.handlePointerDown(x + w / 2, y + h / 2);
  assert.equal(m.popup, 'missions');
  m.popup = null;
  const [ex, ey, ew, eh] = on.event; // 예전 이벤트 칸은 빈 곳
  m.handlePointerDown(ex + ew / 2, ey + eh / 2);
  assert.equal(m.popup, null);
  assert.ok(m._modeH() < menu(true)._modeH());
  const [cx, cy, cw, ch] = m._crystal();
  m.handlePointerDown(cx + cw / 2, cy + ch / 2);
  assert.equal(m.handlePointerUp(cx + cw / 2, cy + ch / 2), null);
  assert.equal(m.crystalTapAt, null);
});
