// 환생 서버 사본: config/rebirth.json == server/supabase/functions/_shared/rebirth.json(서버 save-put 검사가 읽는 숫자).
// 공식이 같은지는 server/supabase/tests/rebirth_test.ts(Deno - 서버 TS와 src/core/rebirth/rebirth.js를 같이 부른다).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));

test('환생 설정: config와 서버 사본이 같다', () => {
  assert.deepEqual(read('../server/supabase/functions/_shared/rebirth.json'), read('../config/rebirth.json'));
});
