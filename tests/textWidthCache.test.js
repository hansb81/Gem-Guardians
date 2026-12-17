// uiKit.textWidth 캐시: 같은 글꼴·문자열은 measureText를 한 번만, 글꼴이 다르면 따로 잰다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { textWidth } from '../src/render/uiKit.js';

test('textWidth는 글꼴·문자열별로 한 번만 잰다', () => {
  let calls = 0;
  const ctx = { font: '12px A', measureText: (s) => (calls++, { width: s.length * (ctx.font === '12px A' ? 6 : 10) }) };
  assert.equal(textWidth(ctx, 'abc'), 18);
  assert.equal(textWidth(ctx, 'abc'), 18);
  assert.equal(calls, 1);
  ctx.font = '20px A';
  assert.equal(textWidth(ctx, 'abc'), 30);
  assert.equal(calls, 2);
  ctx.font = '12px A';
  assert.equal(textWidth(ctx, 'abcd'), 24);
  assert.equal(calls, 3);
});
