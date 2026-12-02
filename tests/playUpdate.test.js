// Play 인앱 업데이트 정보 읽기(docs/app-update.md §5-3, src/platform/capacitor/playUpdate.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPlayUpdate } from '../src/platform/capacitor/playUpdate.js';

// @capawesome/capacitor-app-update 8.x enum 값
const E = { AppUpdateAvailability: { UPDATE_NOT_AVAILABLE: 1, UPDATE_AVAILABLE: 2, UPDATE_IN_PROGRESS: 3 }, FlexibleUpdateInstallStatus: { DOWNLOADING: 2, INSTALLED: 4, DOWNLOADED: 11 } };

test('다 받아 두고 껐다 켬 = downloaded(-> [다시 시작] 다시), 받을 수 있음은 따로', () => {
  assert.deepEqual(readPlayUpdate({ updateAvailability: 2, installStatus: 11 }, E), { available: true, downloaded: true });
  assert.deepEqual(readPlayUpdate({ updateAvailability: 2, installStatus: 2 }, E), { available: true, downloaded: false });
  assert.deepEqual(readPlayUpdate({ updateAvailability: 1 }, E), { available: false, downloaded: false });
  assert.deepEqual(readPlayUpdate(null, E), { available: false, downloaded: false });
});

test('enum 값이 설치된 플러그인과 같다', async () => {
  const src = await import('node:fs').then((fs) => fs.readFileSync('node_modules/@capawesome/capacitor-app-update/dist/esm/definitions.d.ts', 'utf8'));
  assert.match(src, /UPDATE_AVAILABLE = 2/);
  assert.match(src, /DOWNLOADED = 11/);
});
