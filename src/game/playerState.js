// 진행도/재화 상태. 화면(HUD)과 BattleController가 이 객체 하나만 읽고 쓴다. 저장은
// storage(src/platform/storage.js - 마켓 어댑터 저장소)로 한다 - docs/balance.md
// §8 "저장: 최고 층, 현재 층, 골드, 탑 5개 레벨".
import { storage } from '../platform/storage.js';
import { towerLevelCost, maxTowerLevelUps, evenTowerLevelUps, capGold } from '../core/economy/economy.js';
import { normalizeShopSave, passActive } from '../core/shop/shop.js';
import { kstDate } from '../core/kst.js';
import { migrateSave, defaultSkillLevels, SAVE_VERSION } from '../core/inventory/inventory.js';
import { Inventory } from './inventory.js';
import { normalizeRanking } from '../ranking/rankingSave.js';
import { createRng } from '../core/rng.js';
import { migrateTutorialSave } from '../tutorial/tutorial.js';
import { migrateGuideSave, migrateItemPractice } from './guideTriggers.js';
import { normalizeMine, syncUnlocks } from '../core/mine/mine.js';
import { normalizeStory } from '../core/story.js';
import { normalizeMissions, normalizeAch } from '../core/missions/missions.js';
import { normalizeRebirth, rebirthBlock, doRebirth, buyPerk, rebirthMods } from '../core/rebirth/rebirth.js';

const NO_MODS = Object.freeze({ atk: 1, gold: 1, wall: 1, spirit: 1 });

// 키 v2: 상점(shop) 추가 때 올린 저장 키. 예전 키(v1)만 있으면 그걸 읽어 v2 키로 저장한다.
// 저장 형식 버전(saveVersion)은 키와 별개 - 2 = 아이템·장착·예약·젬 스킬이 inv 묶음(docs/inventory.md 2장).
const STORAGE_KEY = 'gemGuardians.save.v2';
// 보상 광고 이어하기 하루 기록 { day, count } - 예전엔 save 밖 키였다(docs/auth.md §1-B: save 안으로).
const OLD_AD_CONTINUE_KEY = 'adContinue';
const LEGACY_KEYS = ['gemGuardians.save.v1'];
const TOWER_COUNT = 5;

function defaults() {
  // shop = { purchasedOnce[], firstBuyUsed[], passes{weekly,monthly: {endDay, claimedDay}}, passHistory[최근 5건], freeClaimedDate, day, offers }
  // (src/core/shop/shop.js defaultShopSave) - config/shop.json을 읽은 뒤 initShop이 채운다.
  // tutorial = 최초 진입 튜토리얼(docs/tutorial.md) - done이 true가 아니면 1층 진입 때 실행.
  return { gold: 0, diamonds: 0, floor: 1, bestFloor: 1, towerLevels: Array(TOWER_COUNT).fill(1), shop: null, tutorial: { done: false, version: 1 } };
}

// 랭킹용 기기 id. 서버 단계에서는 서버가 준 id로 바뀐다(docs/ranking.md 13-2 players).
function newPlayerId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  // shortcut: 비보안 컨텍스트(http LAN)에선 randomUUID가 없어 시각 씨앗 id - 서버 단계에서 서버 id로 교체
  return `p-${Date.now().toString(36)}-${Math.floor(createRng(Date.now())() * 1e9).toString(36)}`;
}

class PlayerState {
  constructor() {
    let saved = storage.load(STORAGE_KEY);
    for (const key of LEGACY_KEYS) saved ??= storage.load(key);
    // 세이브 키는 있는데 못 읽음(JSON 깨짐) - 기본값으로 시작하되, 클라우드 저장이 이 빈 진행을 서버에 올리지 않고
    // 충돌 확인(서버 / 이 기기)을 먼저 띄운다(src/net/cloudSave.js init). 원문은 storage가 '.corrupt' 키에 남긴다.
    this.loadFailed = saved == null && [STORAGE_KEY, ...LEGACY_KEYS].some((k) => storage.has(k));
    const { inv, saveVersion, ...rest } = migrateSave(saved, Math.floor(Date.now() / 1000)) ?? {};
    Object.assign(this, defaults(), rest);
    this.gold = capGold(this.gold);
    if (!Array.isArray(this.towerLevels) || this.towerLevels.length !== TOWER_COUNT) {
      this.towerLevels = Array(TOWER_COUNT).fill(1);
    }
    // 튜토리얼 필드가 없던 세이브는 플레이 흔적이 있으면 done:true(src/tutorial/tutorial.js migrateTutorialSave).
    this.tutorial = migrateTutorialSave(saved);
    // 아이템·장착·예약·영구 보유는 전부 여기(src/game/inventory.js). 지갑은 this.gold/diamonds.
    this.inventory = new Inventory(inv, { wallet: this, save: () => this.save() });
    // 랭킹(docs/ranking.md 7-1) - 읽고 쓰는 곳은 src/ranking/rankingService.js(LocalRankingService) 하나.
    this.ranking = normalizeRanking(this.ranking, { bestFloor: this.bestFloor, nowMs: Date.now() });
    this.ranking.profile.playerId ||= newPlayerId();
    const oldAd = storage.load(OLD_AD_CONTINUE_KEY);
    if (oldAd) {
      this.adContinue ??= oldAd;
      storage.remove(OLD_AD_CONTINUE_KEY);
      this.save();
    }
    this.adContinue ??= null;
    // 본 적 있는 권유 팝업 id(계정 연결 권유 'floor15'·'firstPurchase' - docs/auth.md §8). save 안이라 클라우드로 같이 간다.
    if (!Array.isArray(this.nudges)) this.nudges = [];
    // 광산(docs/mine.md 9장) - 블록이 없던 저장은 기본값. 해금 판정은 config를 읽은 뒤 initMine이 한다.
    this.mine = normalizeMine(this.mine);
    // 스토리(docs/story.md) 본 항목 - 지난 층 채우기는 config를 읽은 뒤 initStory.
    this.story = { seen: Array.isArray(this.story?.seen) ? this.story.seen : [] };
    // 임무·업적(docs/missions.md 6-1) - 블록이 없던 저장은 빈 블록(고르기·소급은 config를 읽은 뒤 src/game/missions.js).
    this.missions = normalizeMissions(this.missions);
    this.ach = normalizeAch(this.ach);
    // 인앱 리뷰(docs/in-app-review.md, src/game/reviewPrompt.js). installedAt·sessions는 이 기록이 생긴 버전부터 센다.
    this.reviewPrompt = { attempts: 0, lastAttemptAt: 0, firedTriggers: [], pendingTrigger: null, ...this.reviewPrompt };
    this.installedAt ??= Date.now();
    // shortcut: 앱을 새로 켠 횟수(백그라운드 복귀는 안 셈), 세션 수를 다른 곳에 쓰게 되면 복귀도 센다. 저장은 initShop이 한다.
    this.sessions = (this.sessions ?? 0) + 1;
    this.mineConfig = null; // config/mine.json - 없으면 광산 기능 없음
    // 환생(docs/rebirth.md) - 블록은 스위치가 켜졌을 때만 initRebirth가 만든다. 꺼져 있으면 저장에 있던 블록을 그대로 두고(undefined면 저장에 안 들어감) 쓰지 않는다.
    this.rebirthConfig = null;
    this.onSaved = null; // 클라우드 저장(src/net/cloudSave.js)이 dirty 표시용으로 끼운다 - playerState는 net을 모른다.
    this.saveBlocked = false; // 서버 save를 받아 다시 불러오기 직전 - 그 사이 저장이 받은 save를 덮지 않게.
  }

  save() {
    if (this.saveBlocked) return;
    storage.save(STORAGE_KEY, this.snapshot());
    this.onSaved?.();
  }

  // 저장(과 클라우드 업로드)하는 객체 그대로.
  snapshot() {
    return {
      saveVersion: SAVE_VERSION,
      gold: this.gold,
      diamonds: this.diamonds,
      paidDiamonds: this.paidDiamonds,
      floor: this.floor,
      bestFloor: this.bestFloor,
      towerLevels: this.towerLevels,
      shop: this.shop,
      inv: this.inventory.data,
      ranking: this.ranking,
      tutorial: this.tutorial,
      adContinue: this.adContinue,
      nudges: this.nudges,
      mine: this.mine,
      story: this.story,
      missions: this.missions,
      ach: this.ach,
      reviewPrompt: this.reviewPrompt,
      installedAt: this.installedAt,
      sessions: this.sessions,
      ...(this.guide && { guide: this.guide }), // initGuide 전(설정 로드 전)엔 없을 수 있다 - 없던 저장은 키를 안 넣는다
      ...(this.rebirth && { rebirth: this.rebirth }), // 스위치가 꺼져 있고 블록이 없던 저장은 키 자체를 안 넣는다
    };
  }

  // config/story.json을 읽은 뒤 - 이미 지난 층의 대사·카드(와 튜토리얼을 끝냈으면 오프닝)를 본 것으로.
  initStory(cfg) {
    const before = this.story.seen.length;
    this.story = normalizeStory(this.story, cfg, { bestFloor: this.bestFloor, tutorialDone: this.tutorial?.done === true });
    if (this.story.seen.length !== before) this.save();
  }

  markStorySeen(id) {
    if (this.story.seen.includes(id)) return;
    this.story.seen.push(id);
    this.save();
  }

  // 상점 저장 상태(config/shop.json) - 없는 키만 채운다. 젬 스킬 기본 레벨(색 1, 특수 기술 해금 전 0)도
  // 없는 키만 inventory.perm.skills에 채운다. initItems와 같은 시점에 한 번.
  initShop(shopConfig) {
    this.shop = normalizeShopSave(this.shop, shopConfig);
    // 유료 다이아를 나누기 전 저장: 결제로 받은 기본 다이아까지만 유료, 나머지는 무료(이 앱 전에 산 사람만 해당).
    if (!Number.isFinite(this.paidDiamonds)) {
      const diaOf = (tx) => shopConfig.products?.[/^iap:([^:]+):/.exec(tx)?.[1]]?.grant?.diamonds ?? 0;
      this.paidDiamonds = this.inventory.data.grantedTx.reduce((n, tx) => n + diaOf(tx), 0);
    }
    this.paidDiamonds = Math.max(0, Math.min(this.paidDiamonds, this.diamonds));
    const skills = this.inventory.data.perm.skills;
    for (const [key, lv] of Object.entries(defaultSkillLevels(shopConfig.skills))) skills[key] ??= lv;
    this.save();
  }

  // 임시 지급(docs/items.md - 상점 전 단계 값, docs/inventory.md 4·8장): unlockFloor 없는 아이템 중 txId
  // 'start:{id}'를 아직 안 받은 것만 starterCount(없으면 starter.count)개 - 첫 실행이면 전부, config에 새 아이템이
  // 생기면 그것만. 장착이 비어 있었으면(첫 실행) 기본 장착. unlockFloor가 있는 아이템(해제 부적)은 최고 층이 닿고
  // 아직 한 번도 가진 적 없으면 txId 'unlock:{id}'로 지급 - 층이 오를 때마다 다시 부른다.
  initItems(itemsConfig) {
    const inv = this.inventory;
    inv.setConfig(itemsConfig);
    const { starter } = itemsConfig;
    const countOf = (id) => itemsConfig.items[id].starterCount ?? starter.count;
    const startIds = Object.keys(itemsConfig.items).filter((id) => (itemsConfig.items[id].unlockFloor ?? 1) <= 1);
    inv.expandStartTx(startIds); // 'start' 한 줄 기록(인벤토리 A 저장) -> start:{id}
    const newIds = startIds.filter((id) => !inv.data.grantedTx.includes(`start:${id}`));
    if (newIds.length > 0) {
      const fresh = inv.data.loadout.hotbar.every((id) => id == null);
      inv.grant({ items: Object.fromEntries(newIds.map((id) => [id, countOf(id)])) }, { src: 'start', txId: newIds.map((id) => `start:${id}`) });
      // 지급 때 빈 칸 자동 장착이 config 순서로 채웠으니 기본 장착으로 맞춘다(equip은 같은 아이템이면 자리 바꾸기).
      if (fresh) starter.equipped.forEach((id, i) => inv.equip(i, id));
    }
    for (const [id, it] of Object.entries(itemsConfig.items)) {
      if ((it.unlockFloor ?? 1) > 1 && this.isItemUnlocked(id) && !(id in inv.data.items)) {
        inv.grant({ items: { [id]: countOf(id) } }, { src: 'floorUnlock', txId: `unlock:${id}` });
      }
    }
  }

  // 정령(config/spirits.json, docs/spirits.md) - 설정을 꽂고 시작 정령을 한 번 지급(새 저장·정령이 없던 옛 저장).
  // bossEvery = 보스 층 간격(balance floorShape.bossEvery) - bestFloor 아래 보스 층은 이미 깬 층이라 보스 정령을 소급 지급한다.
  initSpirits(spiritsConfig, bossEvery = 0) {
    const cleared = [];
    if (bossEvery > 0) for (let f = bossEvery; f < this.bestFloor; f += bossEvery) cleared.push(f);
    this.inventory.initSpirits(spiritsConfig, cleared);
  }

  // 광산 저장을 config에 맞추고, 이미 넘긴 보스층의 광맥을 전부 연다(기존 저장 - docs/mine.md 4-2). now = ms.
  initMine(mineConfig, now) {
    this.mineConfig = mineConfig;
    this.mine = normalizeMine(this.mine, mineConfig);
    this.unlockMineVeins(this.bestFloor - 1, now); // bestFloor = 다음에 깰 층
  }

  // clearedFloor까지 깬 것으로 광산·광맥 해금. 새로 열린 광맥 id 배열(없으면 빈 배열). 열렸으면 저장.
  unlockMineVeins(clearedFloor, now) {
    if (!this.mineConfig) return [];
    const wasUnlocked = this.mine.unlocked;
    const opened = syncUnlocks(this.mineConfig, this.mine, clearedFloor, now, this.hasMonthlyPass(kstDate(now)));
    if (opened.length > 0 || this.mine.unlocked !== wasUnlocked) this.save();
    return opened;
  }

  // 월간 패스 기간 중(광산 생산 +25% - docs/mine.md 8장). 구매 날짜 기준 - today = KST 날짜(서버 날짜가 있으면 호출부가 넘긴다).
  hasMonthlyPass(today = kstDate(Date.now())) {
    return passActive(this.shop?.passes?.monthly, today);
  }

  // config/rebirth.json(스위치가 켜졌을 때만 넘긴다). 블록이 없던 저장 = 기본값(runBest = bestFloor).
  // 가이드(docs/guide.md 1-3) - 필드가 없던 저장만 랭킹·환생 설정의 해금 층으로 마이그레이션. floors = migrateGuideSave 인자.
  initGuide(floors) {
    let changed = false;
    if (!(this.guide && Array.isArray(this.guide.seen) && Array.isArray(this.guide.pending))) {
      this.guide = migrateGuideSave(this, floors);
      changed = true;
    }
    if (migrateItemPractice(this.guide, this.bestFloor ?? 1)) changed = true; // itemPractice 이전 세이브(3층 이상 = 본 것으로)
    if (changed) this.save();
  }

  initRebirth(cfg) {
    if (!cfg?.enabled) return;
    this.rebirthConfig = cfg;
    this.rebirth = normalizeRebirth(this.rebirth, this.bestFloor);
  }

  get rebirthOn() {
    return !!this.rebirthConfig;
  }

  // 이번 판 최고 층(bestFloor와 같은 뜻 = 다음에 깰 층). 스위치가 꺼져 있으면 bestFloor.
  get runBest() {
    return this.rebirthOn ? this.rebirth.runBest : this.bestFloor;
  }

  // 전투 배율 { atk, gold, wall, spirit }. comp = 경쟁 모드(특성 없음).
  rebirthMods(comp = false) {
    return this.rebirthOn ? rebirthMods(this.rebirthConfig, this.rebirth.perks, comp ? 'comp' : 'normal') : NO_MODS;
  }

  // 환생을 못 하는 이유(core rebirthBlock) 또는 null. 전투 중(in_battle)은 BattleController.rebirthBlock이 더한다.
  rebirthBlock() {
    return this.rebirthOn ? rebirthBlock(this.rebirthConfig, this.rebirth) : 'off';
  }

  // 환생 실행 - 계산은 core doRebirth, 여기서는 결과를 한 번에 넣고 한 번 저장(저장 키 하나라 반만 저장되는 일이 없다).
  // data = { balance, enemies, obstacles, floorsData }. 전투 중인지는 호출부(BattleController.rebirth)가 본다.
  rebirthNow(data, opts) {
    if (!this.rebirthOn) return { ok: false, reason: 'off' };
    const r = doRebirth(this.rebirthConfig, data, { bestFloor: this.bestFloor, rebirth: this.rebirth, skills: this.inventory.data.perm.skills }, opts);
    if (!r.ok) return r;
    this.rebirth = r.rebirth;
    this.gold = capGold(r.gold);
    this.towerLevels = Array(TOWER_COUNT).fill(1);
    Object.assign(this.inventory.data.perm.skills, r.skills);
    this.floor = r.start;
    this.save();
    Promise.resolve(storage.flush()).catch(() => {}); // 저장 즉시
    return r;
  }

  // 이번 판 전투 시간(초) - main 루프가 지표 playSec과 같은 조건(경쟁 제외)으로 부른다. 저장은 다음 저장에 같이 실린다.
  addRunSec(sec) {
    if (this.rebirthOn) this.rebirth.runSec += sec;
  }

  buyRebirthPerk(id) {
    if (!this.rebirthOn) return { ok: false, reason: 'off' };
    const r = buyPerk(this.rebirthConfig, this.rebirth, id);
    if (r.ok) this.save();
    return r;
  }

  isItemUnlocked(id) {
    return this.bestFloor >= (this.inventory.config?.items[id]?.unlockFloor ?? 1);
  }

  // 개발용 - 지금 상태를 v1 저장 형식(items/equipped/preFloor/shop.skillLv)으로 되돌려 저장. 다시 불러오면
  // (새로고침) 생성자가 마이그레이션을 다시 돈다. grantedTx·log는 v1에 없으므로 사라진다.
  devRevertSaveToV1() {
    const { items, loadout, perm } = this.inventory.data;
    const equipped = loadout.hotbar.slice(0, this.inventory.slotCount());
    storage.save(STORAGE_KEY, {
      gold: this.gold, diamonds: this.diamonds, floor: this.floor, bestFloor: this.bestFloor, towerLevels: this.towerLevels,
      items: { ...items }, equipped, preFloor: { ...loadout.preFloor },
      shop: this.shop && { ...this.shop, skillLv: { ...perm.skills } },
    });
  }

  addGold(amount) {
    this.gold = capGold(this.gold + amount);
  }

  // 지금 층이 그 플레이어의 "맨 앞(bestFloor)"이면 처음 클리어 - 그래야 docs/balance.md §8의
  // clearBonusMul/replayClearMul 구분이 성립한다(한 번 넘어간 층을 dev 도구 등으로 다시 깨면
  // replay).
  isFirstClearOf(floor) {
    return floor >= this.bestFloor;
  }

  // 골드 첫 클리어 - 환생이 켜져 있으면 이번 판 기준(docs/rebirth.md 3장), 아니면 isFirstClearOf와 같다.
  isRunFirstClearOf(floor) {
    return floor >= this.runBest;
  }

  // 층 클리어 후 다음 층으로 진행 - bestFloor를 갱신하고 저장한다. 클리어 보상은
  // BattleController가 economy.clearBonus()로 계산해 addGold로 넣어준 뒤 이 메서드를 부른다.
  advanceFloor() {
    this.bestFloor = Math.max(this.bestFloor, this.floor + 1);
    if (this.rebirthOn) this.rebirth.runBest = Math.max(this.rebirth.runBest, this.floor + 1);
    this.floor += 1;
    this.save();
  }

  towerLevel(index) {
    return this.towerLevels[index];
  }

  nextTowerLevelCost(balance, index) {
    return towerLevelCost(balance, this.towerLevels[index]);
  }

  // 탑 탭 레벨업 - 골드가 충분하면 즉시 1레벨 올리고 저장, 모자라면 false(흔들림 연출용).
  tryLevelUpTower(balance, index) {
    const level = this.towerLevels[index];
    if (level >= balance.tower.maxLevel) return false;
    const cost = towerLevelCost(balance, level);
    if (this.gold < cost) return false;
    this.gold -= cost;
    this.towerLevels[index] = level + 1;
    this.save();
    return true;
  }

  // MAX 버튼 - 지금 골드로 살 수 있는 만큼 한 번에 올린다. 한 레벨도 못 올리면 false.
  levelUpTowerMax(balance, index) {
    const { levels, cost, newLevel } = maxTowerLevelUps(balance, this.towerLevels[index], this.gold);
    if (levels === 0) return false;
    this.gold -= cost;
    this.towerLevels[index] = newLevel;
    this.save();
    return true;
  }

  // 일괄 강화 - 다섯 석상을 골고루(낮은 레벨부터) 지금 골드만큼 올린다. 한 레벨도 못 올리면 false.
  levelUpAllEven(balance) {
    const { levels, cost, count } = evenTowerLevelUps(balance, this.towerLevels, this.gold);
    if (count === 0) return false;
    this.gold -= cost;
    for (let i = 0; i < levels.length; i++) this.towerLevels[i] = levels[i];
    this.save();
    return true;
  }
}

export const playerState = new PlayerState();
