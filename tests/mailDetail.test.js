// 공지 우편 전체 글 팝업: 목록 줄 탭·안 읽은 공지 [확인] -> 팝업, 팝업 [확인] -> 읽음 처리(mailClaim) 후 목록으로.
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.Image ??= class {}; // MainMenuScreen 생성자가 배경 폴백을 로드한다 - Node엔 Image가 없다.
const { MainMenuScreen } = await import('../src/render/mainMenuScreen.js');

const mid = ([x, y, w, h]) => [x + w / 2, y + h / 2];

function menu(list) {
  const m = new MainMenuScreen();
  m._transform = { offsetX: 0, offsetY: 0, k: 1 };
  m.server = { mail: { list, busy: false } };
  m.popup = 'mail';
  return m;
}

test('공지 우편: 목록 [확인]·줄 탭은 팝업만 열고, 팝업 [확인]이 mailClaim', () => {
  const notice = { id: 7, title: { ko: '긴 공지', en: 'Long notice' }, bundle: {}, claimed: false };
  const gift = { id: 8, title: { ko: '선물', en: 'Gift' }, bundle: { diamonds: 10 }, claimed: false };
  const m = menu([notice, gift]);
  const rows = () => m._mailRows(m._popupCardBasis());

  assert.equal(m.handlePointerDown(...mid(rows()[0].btn)), null, '목록 [확인]은 읽음 처리 안 함');
  assert.equal(m.popup, 'mailDetail');
  assert.equal(m.handlePointerDown(...mid(m._eventBtnRect(m._popupCardBasis()))), 'mailClaim:7');
  assert.equal(m.popup, 'mail');

  // 읽은 공지: 줄(버튼 밖) 탭으로 다시 열리고, [확인]은 닫기만.
  notice.claimed = true;
  const [x, y] = [rows()[0].row[0] + 20, rows()[0].row[1] + 20];
  m.handlePointerDown(x, y);
  m.handlePointerUp(x, y);
  assert.equal(m.popup, 'mailDetail');
  assert.equal(m.handlePointerDown(...mid(m._eventBtnRect(m._popupCardBasis()))), null);
  assert.equal(m.popup, 'mail');

  // 보상 우편은 그대로: 줄 탭으로 안 열리고 [받기]는 바로 mailClaim.
  const [gx, gy] = [rows()[1].row[0] + 20, rows()[1].row[1] + 20];
  m.handlePointerDown(gx, gy);
  m.handlePointerUp(gx, gy);
  assert.equal(m.popup, 'mail');
  assert.equal(m.handlePointerDown(...mid(rows()[1].btn)), 'mailClaim:8');
});
