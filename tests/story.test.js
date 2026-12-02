// 스토리(docs/story.md, src/core/story.js) - seen 채우기, 보스층 첫 도전만 대사, 101층·경쟁 모드·튜토리얼 제외, 보스 등장 멈춤.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeStory, bossStoryId, clearStoryId, storyPages, storyRows } from '../src/core/story.js';
import { BattleState } from '../src/battle/battleState.js';
import { ko } from '../src/config/locales/ko.js';
import { en } from '../src/config/locales/en.js';

const cfg = JSON.parse(readFileSync(new URL('../config/story.json', import.meta.url), 'utf8'));
const seenAt = (bestFloor, tutorialDone = true) => normalizeStory(undefined, cfg, { bestFloor, tutorialDone }).seen.sort();

test('seen 채우기: 최고 층 0/15/55/120', () => {
  assert.deepEqual(seenAt(0, false), []);
  assert.deepEqual(seenAt(0), ['opening']);
  assert.deepEqual(seenAt(15), ['boss10', 'clear10', 'opening']);
  assert.deepEqual(seenAt(55), ['boss10', 'boss20', 'boss30', 'boss40', 'boss50', 'clear10', 'clear20', 'clear30', 'clear40', 'clear50', 'opening'].sort());
  const all = seenAt(120);
  assert.equal(all.length, 1 + 10 + 9 + 1);
  assert.ok(all.includes('ending') && all.includes('boss100') && !all.includes('clear100'));
  // 지금 도전 중인 보스층(bestFloor = 다음에 깰 층)은 아직 안 봄 + 이미 본 것은 남는다.
  assert.ok(!normalizeStory({ seen: ['boss20'] }, cfg, { bestFloor: 10, tutorialDone: false }).seen.includes('boss10'));
  assert.ok(normalizeStory({ seen: ['boss20'] }, cfg, { bestFloor: 10, tutorialDone: false }).seen.includes('boss20'));
});

test('보스 대사: 보스층 첫 도전만, 101층·경쟁 모드·튜토리얼은 없음', () => {
  const story = { seen: [] };
  assert.equal(bossStoryId(story, cfg, 10), 'boss10');
  assert.equal(bossStoryId(story, cfg, 11), null);
  assert.equal(bossStoryId(story, cfg, 100), 'boss100');
  assert.equal(bossStoryId(story, cfg, 110), null);
  assert.equal(bossStoryId(story, cfg, 200), null);
  assert.equal(bossStoryId(story, cfg, 10, { comp: true }), null);
  assert.equal(bossStoryId(story, cfg, 10, { tutorial: true }), null);
  story.seen.push('boss10');
  assert.equal(bossStoryId(story, cfg, 10), null, '두 번째 도전');
});

test('클리어 카드 9개 + 100층은 엔딩, 장면·목록', () => {
  const story = { seen: [] };
  assert.equal(clearStoryId(story, cfg, 10), 'clear10');
  assert.equal(clearStoryId(story, cfg, 100), 'ending');
  assert.equal(clearStoryId(story, cfg, 15), null);
  assert.deepEqual(storyPages(cfg, 'boss80').map((p) => p.speaker), ['spirit', 'purple']);
  assert.equal(storyPages(cfg, 'opening').length, 4);
  assert.equal(storyPages(cfg, 'ending').length, 3);
  assert.ok([...storyPages(cfg, 'opening'), ...storyPages(cfg, 'ending')].every((p) => p.cover), '오프닝·엔딩은 전투 화면을 가린다');
  assert.ok(![...storyPages(cfg, 'boss10'), ...storyPages(cfg, 'clear10')].some((p) => p.cover));
  const rows = storyRows({ seen: ['ending', 'boss10', 'opening', 'boss100'] }, cfg);
  assert.deepEqual(rows.map((r) => [r.id, r.ids]), [['opening', ['opening']], ['floor10', ['boss10']], ['floor100', ['boss100', 'ending']]]);
});

test('모든 장면의 문장 키가 ko/en에 있다', () => {
  const get = (dict, key) => key.split('.').reduce((o, k) => o?.[k], dict);
  const ids = ['opening', 'ending', ...cfg.bosses.map((b) => `boss${b.floor}`), ...cfg.clears.map((f) => `clear${f}`)];
  for (const dict of [ko, en]) {
    for (const id of ids) {
      for (const p of storyPages(cfg, id)) {
        for (const key of [p.text, p.title].filter(Boolean)) assert.ok(get(dict, key), `${id} ${key}`);
      }
    }
  }
});

test('holdBoss: 다음 적이 보스면 내지 않고 bossWaiting, 풀면 나온다', () => {
  const stat = (rank) => ({ type: rank, rank, name: rank, hp: 100, def: 0, speed: 1, wallDmg: 1, gold: 1 });
  const bs = new BattleState({
    towersData: [{ id: 'tower_red', color: 'red', stats: { attack: 10 } }],
    resolvedFloor: { wallHp: 100, interval: 1, spawns: [stat('normal'), stat('boss')] },
    battleConfig: { cascadeBonusPerStep: 0, minDamage: 1, attackIntervalSec: 1, effectDurationsMs: {} },
  });
  bs.holdBoss = true;
  for (let i = 0; i < 5; i++) bs.update(1);
  assert.deepEqual(bs.enemies.map((e) => e.rank), ['normal']);
  assert.equal(bs.bossWaiting, true);
  bs.holdBoss = false;
  bs.update(0.1);
  assert.ok(bs.enemies.some((e) => e.rank === 'boss'));
});
