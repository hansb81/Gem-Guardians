// 스토리 A안 「깨진 왕관」(docs/story.md) - 본 항목과 언제 무엇을 띄울지. cfg = config/story.json, 화면은 src/render/storyDialog.js.
// story = save의 { seen: [id] }, id = opening | boss{층} | clear{층} | ending. 문장 키는 locales story.*.

// 이미 지난 층(bestFloor = 다음에 깰 층)의 보스 대사·카드·엔딩과, 튜토리얼을 끝냈으면 오프닝을 본 것으로 채운다.
// 늘 합집합 - 예전 버전 기기에서 진행한 save를 받아도 지난 층 대사가 뜨지 않는다.
export function normalizeStory(story, cfg, { bestFloor, tutorialDone }) {
  const seen = new Set(Array.isArray(story?.seen) ? story.seen : []);
  if (tutorialDone) seen.add('opening');
  for (const b of cfg.bosses) if (b.floor < bestFloor) seen.add(`boss${b.floor}`);
  for (const f of cfg.clears) if (f < bestFloor) seen.add(`clear${f}`);
  if (cfg.endingFloor < bestFloor) seen.add('ending');
  return { seen: [...seen] };
}

const unseen = (story, id) => (id && !story.seen.includes(id) ? id : null);

// 보스층 첫 도전 - 보스 등장 직전 대사. 경쟁 모드·튜토리얼(연습 포함)·config에 없는 층(101층~)은 없음.
export function bossStoryId(story, cfg, floor, { comp = false, tutorial = false } = {}) {
  if (comp || tutorial || !cfg.bosses.some((b) => b.floor === floor)) return null;
  return unseen(story, `boss${floor}`);
}

// 보스 첫 처치 뒤 - 지역 클리어 카드, 마지막 층이면 엔딩.
export function clearStoryId(story, cfg, floor) {
  if (floor === cfg.endingFloor) return unseen(story, 'ending');
  return cfg.clears.includes(floor) ? unseen(story, `clear${floor}`) : null;
}

// 한 항목의 장면들 { speaker: 'spirit'|석상 색, text: 키, title?: 키, image?: 경로, cover?: 전투 화면을 불투명하게 가림 }.
export function storyPages(cfg, id) {
  if (id === 'opening') return cfg.opening.map((o, i) => ({ speaker: 'spirit', text: `story.opening.${i}`, image: o.image ?? null, cover: true }));
  if (id === 'ending') return Array.from({ length: cfg.ending }, (_, i) => ({ speaker: 'spirit', text: `story.ending.${i}`, image: cfg.endingImage ?? null, cover: true }));
  const [, kind, f] = /^(boss|clear)(\d+)$/.exec(id) ?? [];
  if (kind === 'clear') return [{ speaker: 'spirit', title: `story.clear.${f}.title`, text: `story.clear.${f}.body` }];
  const boss = kind && cfg.bosses.find((b) => b.floor === Number(f));
  if (!boss) return [];
  return [
    { speaker: 'spirit', text: `story.boss.${f}.spirit` },
    { speaker: boss.guardian, text: `story.boss.${f}.guardian` },
  ];
}

// 다시 보기 목록 - 본 것만 순서대로. 줄 = 오프닝 / 지역(보스 대사 + 클리어 카드·엔딩). ids = 그 줄에서 이어 볼 항목.
export function storyRows(story, cfg) {
  const seen = new Set(story.seen);
  const rows = seen.has('opening') ? [{ id: 'opening', floor: 0, ids: ['opening'] }] : [];
  for (const { floor } of cfg.bosses) {
    const ids = [`boss${floor}`, floor === cfg.endingFloor ? 'ending' : `clear${floor}`].filter((id) => seen.has(id));
    if (ids.length) rows.push({ id: `floor${floor}`, floor, ids });
  }
  return rows;
}
