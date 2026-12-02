// 닉네임 금칙어(server/supabase/functions/_shared/badwords.ts) - 서버 코드를 Node에서 그대로 불러 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasBadword } from '../server/supabase/functions/_shared/badwords.ts';

test('금칙어: ko/en/ja와 숫자 끼우기·숫자 글자 변형을 거절', () => {
  for (const bad of ['운영자', '씨발', '씨1발', '시이발', '병1신', '개새끼', '느금마', '급식충', '자살왕',
    'ADMIN99', 'Fuck123', 'f4ck', 'fck', 'sh1t', 'B1tch', 'MotherFucker', 'n1gga',
    '運営チーム', 'しね', 'シネ', 'クソ', 'ﾊﾞｶ', 'バカ1', 'kill', 'Kill99', 'くず']) assert.ok(hasBadword(bad), bad);
});

test('금칙어: 정상 이름은 통과(짧은 말은 이름 전체일 때만)', () => {
  for (const ok of ['젬수호자', 'Pixel123', 'さくら', 'Skill', 'Closer', 'Grape', 'Method', 'シネマ', 'くずは', 'Tweed', 'Heroine', '3f9a2c1b77', '사랑해']) {
    assert.ok(!hasBadword(ok), ok);
  }
});
