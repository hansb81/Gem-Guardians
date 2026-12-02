// 번역 사전: ja는 en과 키·배열 길이·{자리표시자}가 같고 ko의 키를 모두 갖는다. 서버 글 대체 언어와 줄바꿈(wrapText)도 함께 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ko } from '../src/config/locales/ko.js';
import { en } from '../src/config/locales/en.js';
import { ja } from '../src/config/locales/ja.js';
import { localized, deviceLocale, LOCALE_IDS } from '../src/config/i18n.js';
import { wrapText } from '../src/render/wrapText.js';

const flat = (o, p = '', out = {}) => {
  for (const [k, v] of Object.entries(o)) typeof v === 'object' ? flat(v, `${p}${k}.`, out) : (out[p + k] = v);
  return out;
};
const holes = (s) => [...new Set(String(s).match(/\{\w+\}/g) ?? [])].sort().join();
test('ja는 en과 키가 같고 자리표시자는 en이나 ko와 같다', () => {
  const e = flat(en), j = flat(ja);
  assert.deepEqual(Object.keys(j).sort(), Object.keys(e).sort());
  const k0 = flat(ko); // mine.maxAt처럼 어순에 따라 자리표시자가 다른 줄에 있는 키는 ko와 같으면 된다
  for (const k of Object.keys(e)) assert.ok([e[k], k0[k]].some((s) => s != null && holes(s) === holes(j[k])), k);
});

test('ja는 ko의 모든 키를 갖는다', () => {
  const j = flat(ja);
  for (const k of Object.keys(flat(ko))) assert.ok(k in j, k);
});

test('localized: 지금 언어 -> 영어 -> 한국어', () => {
  assert.equal(localized({ ko: '가', en: 'A', ja: 'あ' }, 'ja'), 'あ');
  assert.equal(localized({ ko: '가', en: 'A' }, 'ja'), 'A');
  assert.equal(localized({ ko: '가', en: null }, 'ja'), '가');
  assert.equal(localized(undefined, 'ja'), '');
});

test('deviceLocale: 기기 선호 순서대로 가진 언어, 없으면 영어 - 숨긴 ja는 건너뜀', () => {
  assert.equal(deviceLocale(['ja-JP', 'en-US']), 'en');
  assert.equal(deviceLocale(['ja-JP', 'ko-KR']), 'ko');
  assert.ok(!LOCALE_IDS.includes('ja'));
  assert.equal(deviceLocale(['ko-KR']), 'ko');
  assert.equal(deviceLocale(['fr-FR', 'ja']), 'en');
  assert.equal(deviceLocale(['zh-CN']), 'en');
  assert.equal(deviceLocale([]), 'en');
  assert.equal(deviceLocale(undefined), 'en');
});

test('wrapText: ko/en은 공백에서만, ja는 글자 사이 + 금칙', () => {
  const w = (s) => [...s].length;
  assert.deepEqual(wrapText('망치 정령 한글낱말', 5, w), ['망치 정령', '한글낱말']);
  assert.deepEqual(wrapText('Longword ab cd', 5, w), ['Longword', 'ab cd']);
  const lines = wrapText('城壁を守ってください。(次の階)ガーディアン', 6, w);
  assert.equal(lines.join(''), '城壁を守ってください。(次の階)ガーディアン');
  assert.ok(lines.length > 2);
  for (const l of lines) assert.ok(!/^[、。っ)ー]/.test(l) && !/\($/.test(l), l);
  assert.ok(lines.includes('ガーディアン'), '가타카나 낱말은 안 나눈다');
  // 사전 전체: 줄을 이어 붙이면 원문 그대로(글자를 잃지 않는다).
  for (const s of Object.values(flat(ja))) assert.equal(wrapText(s, 10, w).join('').replaceAll(' ', ''), s.replaceAll(' ', ''));
});
