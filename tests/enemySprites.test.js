// 적 스프라이트 파일이 전부 있고, 이름에 공백·'+'·%·#가 없는지(앱인토스에서 이런 이름은 로드 실패 -> 더미 도형).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

test('enemies.json walk 프레임 파일이 있고 URL에 안전한 이름이다', () => {
  const cfg = JSON.parse(readFileSync('config/enemies.json', 'utf8'));
  const dir = cfg.spriteDir ?? 'assets/enemies/';
  for (const [id, m] of Object.entries(cfg.monsters)) {
    const pattern = m.anim?.walk;
    if (!pattern) continue;
    for (const i of m.anim.frames ?? [0]) {
      const file = `${pattern.replace('{i}', i)}.png`;
      assert.match(file, /^[\w.-]+$/, `${id}: ${file}`);
      assert.ok(existsSync(dir + file), `${id}: ${dir}${file} 없음`);
    }
  }
});
