// itch 빌드(docs/itch.md): 저장 키 접두어, 에셋 팩 만들기·찾기, 업로드 검사.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pack, packName } from '../tools/pack-itch.mjs';
import { checkItch, LIMITS } from '../tools/check-itch.mjs';
import { packKey } from '../src/platform/itch/packs.js';

function fakeStorage() {
  const m = new Map();
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

test('itch storage·session·identity는 gg. 접두어 키만 건드린다', async () => {
  const ls = fakeStorage();
  const ss = fakeStorage();
  ls.m.set('dataEpoch', 'other-game');
  ls.m.set('locale', 'fr');
  Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: ss, configurable: true });
  const { default: p } = await import('../src/platform/itch/index.js');
  assert.equal(await p.storage.get('dataEpoch'), null); // 남의 키는 안 보인다
  await p.storage.set('dataEpoch', '1');
  await p.storage.remove('locale');
  assert.equal(ls.m.get('gg.dataEpoch'), '1');
  assert.equal(ls.m.get('dataEpoch'), 'other-game');
  assert.equal(ls.m.get('locale'), 'fr');
  p.session.set('authIntent', 'x');
  assert.deepEqual([...ss.m.keys()], ['gg.authIntent']);
  const id = await p.identity.getUserId();
  assert.equal(ls.m.get('gg.platformUserId'), id);
  assert.equal(ls.m.has('platformUserId'), false);
  assert.equal(p.id, 'itch');
  assert.deepEqual(p.caps.login, []);
  assert.equal(p.caps.storeLinks, null);
  assert.equal(p.caps.coupon, false);
});

test('pack: 폴더별 팩 + 오디오는 확장자별, index로 원본 바이트를 되찾는다', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gg-itch-'));
  try {
    const files = {
      'assets/manifest.json': '{"a":1}',
      'assets/ui/a.png': 'PNGA',
      'assets/ui/sub/b.png': 'PNGBB',
      'assets/sfx/ogg/x.ogg': 'OGG',
      'assets/sfx/mp3/x.mp3': 'MP3',
      'assets/audio/bgm/t.ogg': 'BGM',
      'config/server.json': '{"enabled":false}',
      'src/config/battle.json': '{}',
      'index.html': '<html>',
    };
    for (const [f, s] of Object.entries(files)) {
      mkdirSync(join(dir, f, '..'), { recursive: true });
      writeFileSync(join(dir, f), s);
    }
    assert.equal(packName('assets/ui/sub/b.png'), 'ui');
    assert.equal(packName('assets/sfx/ogg/x.ogg'), 'sfx.ogg');
    assert.equal(packName('assets/audio/bgm/t.ogg'), 'bgm-t.ogg');
    assert.equal(packName('src/config/battle.json'), 'config');
    const { index } = pack(dir);
    assert.equal(index['assets/ui/sub/b.png'].type, 'image/png');
    for (const [f, s] of Object.entries(files)) {
      if (f === 'index.html') continue;
      const e = index[f];
      assert.ok(e, f);
      const bin = readFileSync(join(dir, 'packs', `${e.pack}.bin`));
      assert.equal(bin.subarray(e.off, e.off + e.len).toString(), s, f);
    }
    assert.equal(existsSync(join(dir, 'assets')), false);
    assert.equal(existsSync(join(dir, 'src')), false);
    assert.equal(existsSync(join(dir, 'index.html')), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('packKey: 상대·같은 origin 절대 경로는 같은 키, 다른 origin은 null', () => {
  const base = 'https://html-classic.itch.zone/html/123/';
  assert.equal(packKey('assets/ui/a.png', base), 'assets/ui/a.png');
  assert.equal(packKey('./assets/ui/a.png?v=2', base), 'assets/ui/a.png');
  assert.equal(packKey(`${base}config/server.json`, base), 'config/server.json');
  assert.equal(packKey('https://example.com/assets/ui/a.png', base), null);
  assert.equal(packKey('https://html-classic.itch.zone/html/999/assets/a.png', base), null); // 같은 CDN의 다른 게임
});

test('checkItch: 파일 수·index.html·sw.js·라이브 서버 값', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gg-itch-'));
  try {
    writeFileSync(join(dir, 'sw.js'), '');
    writeFileSync(join(dir, 'a.js'), 'const u = "https://live.supabase.co"');
    let { errors } = checkItch(dir, ['https://live.supabase.co']);
    assert.ok(errors.some((e) => e.includes('index.html')));
    assert.ok(errors.some((e) => e.includes('sw.js')));
    assert.ok(errors.some((e) => e.includes('라이브')));
    rmSync(join(dir, 'sw.js'));
    writeFileSync(join(dir, 'a.js'), '');
    writeFileSync(join(dir, 'index.html'), '');
    assert.deepEqual(checkItch(dir).errors, []);
    mkdirSync(join(dir, 'many'));
    for (let i = 0; i < LIMITS.files; i++) writeFileSync(join(dir, 'many', `${i}`), '');
    ({ errors } = checkItch(dir));
    assert.ok(errors.some((e) => e.includes(`> ${LIMITS.files}`)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
