// 메인 메뉴 화면(assets/menu/README.md, manifest.json, mockups/main-menu.html 시안 A).
// 타이틀에서 터치하면 여기로 온다. 배경은 타이틀과 같은 v2 구조(정지 베이스 + 작은 애니
// 조각 + 코드로 그리는 불씨)라 LayeredBg를 그대로 쓴다 - 조각 시트가 아직 안 왔으면 정지
// 한 장(menu_bg.png), 그것도 없으면 단색 폴백. 그 위에 시안 A의 UI를 manifest의
// layoutA_screenPx(540x960 화면 px) 위치에 그린다. 팝업이 떠 있어도 배경은 계속 돈다.
//
// UI 그림은 assets/ui/menu 팩(assets/ui/menu/README.md) - 기존 인게임 UI 팩과 같은 규격
// (1배 파일, 화면 2배, imageSmoothingEnabled=false, 9-slice는 uiKit의 drawNine)이라
// assetLoader가 "menu/<파일>" 키로 같은 uiImages/uiManifest에 합쳐 둔다.
// 아래 좌표는 모두 540x960 기준("basis")이고 _toScreen이 실제 캔버스 크기로 옮긴다.
// 세부 배치 수치는 art/ui/menu/preview_*.png에서 잰 값이다.
import { loadImage } from './assetLoader.js';
import { formatNum } from './formatNum.js';
import { LayeredBg, bobAt } from './layeredBg.js';
import { loadWinter } from './winter.js';
import { getFontString } from '../config/fonts.js';
import { drawText, drawNine, getUi, getUiMeta, uiReady, pressButton, drawGoogleButton, textWidth } from './uiKit.js';
import { t, getLocale, setLocale, localized, localeName, LOCALE_IDS } from '../config/i18n.js';
import { storage } from '../platform/storage.js';
import { audio } from '../audio/AudioManager.js';
import { HUD_CONFIG } from '../config/hud.js';
import { GAME_INFO, legalUrl } from '../config/gameInfo.js';
import { platform, PLATFORM_ID } from '../platform/index.js';
import { haptics } from '../platform/haptics.js';
import { guardianFxSetting } from './guardianFx.js';
import { drawImageSnapped, screen } from './screenFit.js';
import { createDomInput, placeDomInput } from './ui/domInput.js';
import { splitName } from './rewardPopup.js';
import { wrapText } from './wrapText.js';
import { eventPeriodText, eventButtonState, canClaimEvent, isTap } from '../game/eventRules.js';
import { launchWhenText } from './ui/rankingPopup.js';
import { notify, dateText } from '../notify/notify.js';
import { MISSIONS_POPUP_SIZE, drawMissionsPopup, missionsPointerDown } from './missionsPopup.js';

const FALLBACK_BG = '#221c2b';
const NATIVE_W = 180;
const NATIVE_H = 320;
const DRAW_SCALE = 3; // manifest.layoutA_screenPx 좌표계 기준(네이티브 180x320의 3배 = 540x960).
const BASIS_W = 540;
const BASIS_H = 960;
const ASSET_SCALE = 2; // assets/ui/menu/manifest.json drawScale - 1배 파일을 화면 2배로.

const COLORS = {
  outline: '#0d0a10',
  bone: '#e8dcc0',
  bg2: '#3b3347',
  bg3: '#655a74',
  gold: '#c28a20',
  purple: '#7a3cae',
  blue: '#386cbc',
  redLight: '#ec6a6a',
  dim: '#a59cb2', // 보조 글자(characters.hex)
  overlay: 'rgba(13, 10, 16, 0.75)',
  title: '#f2d264', // 팝업 제목 - 인게임 HUD 제목과 같은 색(2026-11-07 통일).
};

const DEFAULT_LAYOUT = {
  currencyBar: [154, 28, 232, 56],
  attendance: [20, 28, 48, 48],
  event: [20, 92, 48, 48],
  mail: [20, 156, 48, 48], // assets/ui/menu/manifest.json layoutA_screenPx - assets/menu/manifest.json엔 아직 없다.
  missions: [20, 220, 48, 48], // 임무(docs/missions.md 7장) - 그림 menu/btn_missions
  settings: [472, 28, 48, 48],
  shop: [472, 92, 48, 48],
  mine: [472, 156, 48, 48], // 광산(docs/mine.md 15-3) - 글자 라벨 없음
  playButton: [90, 760, 360, 64],
};
// 신단 받침대 = 정비 입구(manifest.altarInventory). 떠 있는 결정(crystalReserved) = 랭킹 입구(docs/ranking.md 2장).
const DEFAULT_ALTAR = { hitArea_screenPx: [174, 510, 192, 174], plate_screenPx: [214, 648, 112, 36], crystalReserved_screenPx: [204, 270, 132, 234] };
// 신단 옆 보물상자 = 보관함 입구(manifest.vaultChest, docs/inventory.md 5-3). idle은 네이티브 좌표(x3).
const DEFAULT_CHEST = {
  idle: { x: 141, y: 201, w: 28, h: 28 },
  open: { file: 'menu_chest_open.png', frameMs: [0, 90, 90, 160] },
  hitArea_screenPx: [408, 600, 116, 118],
  plate_screenPx: [417, 678, 96, 36],
};
// 랭킹 이름판 - 원석 영역 아래쪽(목업 mockups/ranking 시안 1). 받침대 영역과 겹치지 않는다. 폭 = 원석 누르는 영역과 같다.
const RANKING_PLATE = [204, 466, 132, 36];
const PLATE_ICON_GAP = 6;
const PLATE_GROW_X = 6; // 이름판을 좌우·상하로 이만큼씩 키운다.
const PLATE_GROW_Y = 3;
const TAP_LIFT = [-2, -1, 0]; // 누름 연출 프레임마다 왕관 y(네이티브 px, manifest.symbols.rankCrown.tap)

// 재화 바 내부(바 왼쪽 위 기준). 아이콘은 16x16(화면 32), 숫자 칸은 inset 9-slice.
const BAR_ITEMS = [
  { icon: 'icons/gold.png', iconX: 18, boxX: 50, boxW: 72, key: 'gold' },
  { icon: 'icons/diamond.png', iconX: 132, boxX: 162, boxW: 62, key: 'diamonds' },
];
const BAR_BOX_Y = 14;
const BAR_BOX_H = 28;

// 언어 팝업(설정 > 언어, 카드 왼쪽 위 기준): 언어마다 버튼 한 줄, 지금 언어는 강조.
const LANG = { x: 40, y: 88, w: 320, h: 46, rowH: 56, bottom: 22 };
const POPUP_SIZES = {
  mode: [400, 330],
  settings: [400, 552], // 실제 높이 = _settingsLayout
  help: [480, 820],
  about: [480, 820],
  attendance: [400, 180], // 서버가 켜져 있으면 ATT 높이(_popupCardBasis)
  missions: MISSIONS_POPUP_SIZE, // 이벤트 팝업과 같은 틀(src/render/missionsPopup.js)
  event: [520, 640], // 폭 520 = 360dp 폰에서 320dp 배너(basis 480)+여백이 들어가게. 이벤트 목록은 스크롤, 광고 칸은 아래 고정.
  eventDetail: [500, 660], // 광고 없음(main.js syncPopupBanner는 popup === 'event'일 때만)
  mail: [400, 180],
  mailDetail: [500, 480], // 공지 우편 전체 글(목록 줄은 두 줄까지만)
  exit: [400, 240],
  coupon: [400, 312],
  saveConflict: [480, 470], // [취소](L2)·[나중에]가 있으면 CONFLICT_CANCEL_H 더
  account: [400, 380],
  deleteAccount: [440, 470],
  linkNudge: [400, 250],
  updateForce: [440, 300], // docs/app-update.md §5-2 - X 없음
  updateRecommend: [440, 270],
  updateReady: [400, 230],
  compLaunch: [400, 300],
  pushAsk: [460, 380],
  pushRecheck: [420, 270],
  pushAdConfirm: [420, 270],
  language: [400, LANG.y + LOCALE_IDS.length * LANG.rowH + LANG.bottom],
  notify: [400, 236], // 권한이 꺼져 있으면 PUSH.warnH 더
};
// 이벤트 팝업 광고 칸(docs/ads.md 3장): 안내 문구 아래 "광고" 라벨 + 테두리 칸. 칸 = 320x50dp 배너가 들어갈 basis 크기 + 여백 pad.
// 칸 양옆·바로 위에는 버튼을 두지 않는다(AdMob: 버튼 옆 배너 금지) - 닫기 버튼(오른쪽 위)과는 100 이상 떨어져 있다.
// 칸은 카드 아랫변에서 bottom만큼 위, 라벨은 칸 위 labelGap.
const EVENT_AD = { labelGap: 12, pad: 4, bottom: 24, bannerW: 320, bannerH: 50, minCanvasCss: 340 };
// 이벤트 목록(배너 줄) - viewY부터 광고 라벨 위 gap까지 보이고 그 안에서 스크롤.
const EVENT_LIST = { viewY: 84, side: 24, gap: 20, rowH: 110, rowGap: 12, hintH: 40 };
// 배너 줄(목록·상세 공통, 줄 왼쪽 위 기준): 그림 236x55를 2배, 제목·기간 글자, 받음 도장 2배, 빨간 점 3배.
const EVENT_ROW = { w: 472, h: 110, title: [52, 36], period: [52, 78], stamp: [388, 22], badge: [442, 6], notice: [396, 12, 64, 26], srcW: 236, srcH: 55 };
// 상세 팝업(카드 왼쪽 위 기준, 가운데 정렬). 보상 칸 아이콘: 14px 아이템 4배, 16px 다이아·골드·정령석 3배.
const EVENT_DETAIL = { bannerY: 84, bodyY: 226, bodyLineH: 24, bodyW: 440, rewardY: 296, box: [314, 472, 128], iconY: 46, qtyY: 99,
  periodY: 476, onceY: 500, msgY: 528, btn: [240, 60], btnBottom: 104,
  // notice(안내만): 본문은 view 안에서 스크롤, 기간은 그 아래 고정. view = [y, 아래 여백], bar = [본문 오른쪽 간격, 폭]
  noticeView: [214, 92], noticePeriodBottom: 60, bar: [6, 4] };
// 계정 팝업(카드 왼쪽 위 기준). google = Google 브랜드 버튼(흰 바탕·G 로고 - 픽셀 아트로 다시 그리지 않음, assets/ui/auth/CREDITS.md).
const ACCOUNT = {
  line1Y: 100, noteY: [132, 152], msgY: 250, code: [40, 264, 220, 40], copy: [270, 264, 90, 40], // code·copy = 게임 정보 회원 번호 줄과 같은 동작
  google: [60, 190, 280, 40], signOut: [100, 186, 200, 46], deleteY: 330,
  confirmY: [110, 138, 166], cancel: [40, 220, 150, 46], ok: [210, 220, 150, 46],
};
// 연결 권유(docs/auth.md §8 끝) - 종료 확인과 같은 틀.
// 계정 삭제 확인(docs/auth.md §6): 설명 4줄 -> "삭제" 입력(DOM input, 쿠폰과 같은 방식) -> [삭제]가 켜짐.
const DEL = { bodyY: [96, 122, 148, 174], hintY: 222, input: [70, 244, 300, 52], msgY: 318, cancel: [40, 350, 170, 46], ok: [230, 350, 170, 46], maxLength: 12 };
// 계정 팝업 맨 아래 [계정 삭제](빨간 작은 글씨) 터치 영역.
const ACCOUNT_DEL_HIT = [120, 312, 160, 36];
const NUDGE = { bodyY: [100, 126], later: [40, 170, 150, 46], ok: [210, 170, 150, 46] };
// 업데이트 안내(docs/app-update.md §5-2·5-3, 카드 왼쪽 위 기준). 본문은 bodyW로 줄바꿈.
const UPD = {
  bodyY: 100, lineH: 24, bodyW: 380, size: 15,
  forceOk: [120, 200, 200, 50], verY: 272,
  later: [40, 196, 170, 50], ok: [230, 196, 170, 50],
  readyOk: [110, 150, 180, 50],
};
// 게임 정보 맨 위 "새 버전 1.0.7 [업데이트]" 줄 - 있으면 본문 스크롤 칸이 h만큼 내려간다.
const ABOUT_UPD = { h: 56, textX: 30, textY: 110, btn: [330, 88, 120, 42] };
const COMP_LAUNCH = { bodyY: [102, 130, 158], whenY: 196, ok: [125, 226, 150, 46] };
const CONFLICT_CANCEL_H = 60;
// 웹·itch 빌드만: 설정 맨 아래 "브라우저 데이터를 지우면 진행이 사라진다" 안내 한 줄(저장이 localStorage뿐).
// itch는 iframe이라 Safari(추적 방지)에서도 사라질 수 있어 문구가 다르다(docs/itch.md).
const WEB_NOTE_H = PLATFORM_ID === 'web' ? 30 : PLATFORM_ID === 'itch' ? 44 : 0; // itch 문구는 두 줄(\n)
const WEB_NOTE_KEY = PLATFORM_ID === 'itch' ? 'menu.settings.itchDataNote' : 'menu.settings.webDataNote';
// 쿠폰(docs/coupon.md §1, 카드 왼쪽 위 기준). 버튼은 설정 카드 왼쪽 위(서버 쿠폰 기능이 켜졌을 때만).
const COUPON_BTN = [14, 12, 120, 36];
const COUPON = { hintY: 100, input: [40, 124, 320, 56], msgY: 206, cancel: [40, 236, 150, 46], ok: [210, 236, 150, 46], maxLength: 24 };
export const COUPON_REASONS = ['notFound', 'already', 'expired', 'notStarted', 'soldOut', 'platform', 'tooMany', 'badCode', 'offline', 'banned'];
// 도움말·게임 정보·쿠폰·계정·알림·언어는 X·뒤로가기로 설정에 돌아간다.
const BACK_TO_SETTINGS = new Set(['help', 'about', 'coupon', 'account', 'notify', 'language']);
// 알림 팝업(설정 > 알림, docs/notifications.md §6, 카드 왼쪽 위 기준): 보상 토글 / 광고성 토글 + 작은 글씨 / (권한 꺼짐) 경고 + [설정 열기].
const PUSH = { info: [40, 88, 320, 46], ad: [40, 144, 320, 46], noteY: 206, warnY: 248, openBtn: [250, 228, 110, 40], warnH: 52 };
// 알림 안내 팝업(§4): 본문, 체크박스 줄, 작은 글씨 2줄, [나중에][알림 받기]. 재확인·광고성 동의 = 본문 1~2줄(+ 작은 글씨) + 버튼 2개.
const PUSH_ASK = { bodyY: 104, check: [40, 140, 380, 48], box: 28, noteY: [218, 240], later: [40, 290, 180, 50], ok: [240, 290, 180, 50] };
const PUSH_TWO = { bodyY: [104, 132], subY: 166, cancel: [40, 194, 160, 50], ok: [220, 194, 160, 50] };
// 이벤트 상세는 X·뒤로가기로 이벤트 목록에.
// 종료 확인(뒤로가기 - 메뉴에서). 카드 왼쪽 위 기준.
const EXIT = { bodyY: 110, cancel: [40, 160, 150, 46], ok: [210, 160, 150, 46] };

// 설정 팝업 본문(카드 왼쪽 위 기준). 슬라이더 홈은 slider_track(16x8)을 가로 3-slice로 늘린다.
const SETTINGS = {
  rows: [
    { channel: 'sfx', labelKey: 'menu.settings.sfx', labelY: 101, sliderY: 130 },
    { channel: 'bgm', labelKey: 'menu.settings.bgm', labelY: 177, sliderY: 207 },
  ],
  trackX: 40,
  trackW: 280,
  valueX: 360,
  // 음소거 아래 = 묶음별 2열(홀수면 마지막 칸이 한 줄 다). 높이는 _settingsLayout이 센다.
  mute: [40, 244, 320, 46],
  groupsY: 300,
  labelH: 28,
  rowH: 56,
  col: [40, 206, 154],
  btnH: 46,
  bottom: 14,
};
// 도움말 팝업(카드 왼쪽 위 기준, 카드 480x820). 본문은 locale의 menu.help.pages(쪽마다 { title, image?, body: [문단] }).
// image = assets/ui/help/<이름>.png(tools/make_help_images.py로 만든 설명 그림, 원본 1px = 화면 2px).
// icons = 세로 아이콘 띠(칸 iconCell px 정사각). 문단 i의 첫 줄 왼쪽에 i번째 칸을 그리고 본문을 iconIndent만큼 들여 쓴다(칸보다 뒤 문단은 아이콘 없음).
// 튜토리얼 다시 보기 버튼은 docs/tutorial.md 5장대로 도움말 화면에 둔다.
const HELP = {
  headY: 100,
  bodyX: 30,
  bodyY: 134,
  bodyW: 420,
  lineH: 27,
  paraGap: 10,
  textSize: 14,
  imageScale: 2,
  imageGap: 24, // 그림 아래 ~ 첫 줄 가운데
  iconCell: 10,
  iconScale: 3,
  iconIndent: 40,
  prev: [30, 690, 130, 46],
  next: [320, 690, 130, 46],
  replay: [30, 750, 205, 46],
  story: [245, 750, 205, 46], // 이야기 다시 보기(docs/story.md) - 본 것이 없으면 흐리게
  pageAction: [30, 630, 420, 46], // 쪽 action(예: itemPractice = 아이템 가이드 다시 보기) - 그 쪽에만
};

// 게임 정보 팝업(카드 왼쪽 위 기준, 카드 480x820). 본문은 locale menu.about.body 한 쪽을 위아래로 스크롤한다.
const ABOUT = { viewY: 84, viewBottom: 790, bodyX: 30, bodyW: 420, textSize: 13, lineH: 24, headSize: 16, headH: 40, linkH: 48, link: [90, 4, 300, 38] };
// 본문 줄 높이: 소제목 / 링크 버튼({ link } - 누르면 GAME_INFO.links[link]를 새 창으로) / 문단.
const aboutLineH = (l) => (l.head ? ABOUT.headH : l.link ? ABOUT.linkH : ABOUT.lineH);
// 서버가 켜져 있으면 게임 정보 아래에 플레이어 코드(길게 누르면 복사)와 데이터 삭제 요청 버튼(docs/server.md §10, §14-3).
// cloudY = 클라우드 저장 한 줄(작은 글씨, 코드 칸과 삭제 버튼 사이).
const ABOUT_NET = { viewBottom: 716, code: [30, 722, 314, 40], copy: [354, 722, 96, 40], cloudY: 780 }; // copy = [복사](코드 칸 길게 누르기와 같음)
// 저장 충돌(docs/auth.md §4-2, 카드 왼쪽 위 기준). 두 카드(서버 쪽 / 이 기기) + 각 [이걸로 계속]. confirm = 이 기기 고른 뒤 확인.
const CONFLICT = {
  bodyY: [92, 116],
  cards: [[24, 146, 210, 262], [246, 146, 210, 262]],
  lineY: [30, 76, 104, 132, 160, 184], // 카드 제목, 최고 층, 다이아, 석상 합, 저장 시각, 플랫폼
  pick: [15, 206, 180, 44],
  lostY: 436,
  confirmY: [150, 180, 210],
  lostPaidY: 240,
  cancel: [40, 270, 190, 46],
  ok: [250, 270, 190, 46],
  close: [140, 466, 200, 46], // L2 [취소]
};
const fmt = (n) => (Number.isFinite(n) ? n.toLocaleString('en-US') : '0');
// 'MM/DD HH:mm'(기기 시간대).
function shortTime(ms) {
  if (!ms) return '-';
  const d = new Date(ms);
  const p = (v) => String(v).padStart(2, '0');
  return `${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// 출석(7일판) - 카드 왼쪽 위 기준. 1줄 4칸 + 2줄 3칸, 아래 받기 버튼.
// streakRow = 연속 출석 줄(왼쪽 "연속 n일", 가운데 점, 오른쪽 보너스 아이콘 32px) + 그 아래 안내 문구. dot = 점 한 변, dotGap = 점 사이.
const STONE_ONLY = { spiritStones: 1 }; // 출석 칸에 정령석 아이콘만 그릴 때(_bundleIcon 인자)
const ATT = { cellW: 80, cellH: 100, gap: 8, rowY: [92, 200], streakRow: [24, 308, 352, 48], dot: 8, dotGap: 6, claim: [100, 370, 200, 50] };
const STREAK_DOT = { on: '#f2d264', off: '#3b3347' };
// 우편함 - 한 줄 = 제목 + 보상 + 받기 버튼. rows = 한 번에 보이는 줄 수(넘으면 그 안에서 드래그·휠 스크롤, 이벤트 목록과 같은 방식).
const MAIL = { y: 92, rowH: 72, rows: 6, claim: [272, 10, 92, 44] };
// 보상 없는 공지 우편(관리자 '공지만' = 번들 {}). 받으면 보상 팝업 없이(빈 delta) 읽음 처리만.
const isNoticeMail = (m) => !!m.bundle && typeof m.bundle === 'object' && !Object.keys(m.bundle).length;
const PLACEHOLDER = '#5a5266'; // 아이템 아이콘이 아직 안 불렸을 때 자리
const TOAST = { y: 730, topY: 120, ms: 3000 }; // topY = 팝업 카드 위(임무 팝업 받기 안내)

// slider_track manifest의 fill = { x: 2, y: 2, h: 4, padRight: 2 } 원본 px -> 화면 2배.
const TRACK_FILL = { x: 4, y: 4, h: 8, padRight: 4 };

// 모드 선택 팝업 본문(카드 왼쪽 위 기준).
const MODE = {
  titleY: 50,
  normal: [40, 82, 320, 68],
  competitive: [40, 182, 320, 68],
  hintY: 278,
};

async function fetchJson(path) {
  try {
    const res = await fetch(path);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

function ready(state) {
  return !!(state && state.loaded && !state.failed);
}

function pointInRect(x, y, rect) {
  return x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export class MainMenuScreen {
  constructor() {
    this.manifest = null;
    this.bg = null; // 정지 폴백(menu_bg.png) - 조각 시트가 오기 전까지만 쓴다.
    this.bgLayers = new LayeredBg('assets/menu');
    // 종료 확인 모달 종류: 'app' = 메뉴에서 앱 종료, 'floor' = 전투(층 클리어·패배 정비 팝업)에서 마을로.
    this.exitKind = 'app';
    this._transform = null; // 최근 draw()의 {offsetX, offsetY, k} - 포인터 판정에 그대로 쓴다.
    this._assets = null; // CanvasRenderer.assets(uiImages/uiManifest) - draw()마다 받는다.

    this.helpFeatureOn = () => true; // main.js가 끼운다: 도움말 쪽 feature('rebirth') 켜짐 여부
    // 가이드 빨간 점(docs/guide.md 4·5장) - main.js가 끼운다: compBadge = 플레이 버튼·경쟁 칸, altarBadge = 제단 이름판.
    this.compBadge = () => false;
    this.altarBadge = () => false;
    this.popup = null; // null | 'mode' | 'settings' | 'help' | 'about' | 'attendance' | 'event' | 'mail' | 'exit' | 'coupon' | 'saveConflict' (정비·보관함은 main.js의 정비 팝업)
    this.account = null; // main.js: { state(), cloud(), googleOn(), busy, msg, confirm } - 서버 켜짐 + caps.login 있을 때만
    this._googleG = null;
    loadImage('assets/ui/auth/google_g_light_square.png').then((st) => (this._googleG = st));
    this.conflict = null; // 저장 충돌 팝업 인자 { bodyKey, titles:[서버 쪽, 이 기기], server:{요약, updatedAt, platform}, device:{요약}, confirm }
    this._delInput = null; // 계정 삭제 팝업의 DOM <input>("삭제" 입력)
    this._couponInput = null; // 쿠폰 팝업의 DOM <input>(열 때 만들고, 팝업이 바뀌면 draw가 뗀다)
    this._couponMsg = null; // 실패 reason - 입력 칸 아래 빨간 한 줄
    this.dispatch = () => false; // serverUi: 메뉴 action 처리(쿠폰 입력 칸 Enter = 받기)
    this._modeLockHint = false;
    this._pressed = null; // 누르고 있는 버튼 id - _pressed 그림으로 바꿔 그린다.
    // 상자 열기 연출을 시작한 시각(ms). null이 아닌 동안 상자는 열린 그림이고 메뉴 입력을 안 받는다 - 보관함 팝업이 닫히면 main.js가 null로.
    this.chestOpenAt = null;
    this._chestOpenImg = null;
    // 원석 누름 연출(crystal_tap)을 시작한 시각(ms). null이 아닌 동안 메뉴 입력을 안 받는다 - main.js가 crystalTapMs() 뒤 랭킹을 열며 null로.
    this.crystalTapAt = null;
    // 제단 문양 탭 연출(altarRune.tap)을 시작한 시각(ms). null이 아닌 동안 메뉴 입력을 안 받는다 - main.js가 altarTapDone()으로 정비를 연다.
    this.altarTapAt = null;
    this.swirlAt = null; // 새 시즌 소용돌이를 시작한 시각(ms) - main.js가 켜고, 다 돌면 그리면서 null로
    this.crown = () => 'iron'; // main.js: 왕관 금속(iron|bronze|silver|gold = 이번 주 경쟁 구간)
    this._sym = new Map(); // manifest.symbols 시트 파일 -> 로드 상태
    this._now = 0;
    this._drawSymbols = this._drawSymbols.bind(this);
    this._drag = null; // 설정 슬라이더를 끌고 있는 중 - { channel, rect } | null.
    this._helpPage = 0;
    this._helpWrap = null; // { key, lines } - 쪽·배율·언어가 같으면 줄바꿈 결과를 다시 쓴다.
    this._aboutScroll = 0; // 게임 정보 본문 스크롤(basis px).
    this._eventScroll = 0; // 이벤트 목록 스크롤(basis px).
    this._mailScroll = 0; // 우편 목록 스크롤(basis px).
    this._mailDetailId = null; // 전체 글 팝업에 띄운 공지 우편 id
    this._mailWrap = new Map(); // 공지 우편 id -> { text, lines } (_mailTitleLines)
    this._noticeScroll = 0; // 안내(notice) 상세 본문 스크롤(basis px).
    // 이벤트 목록(docs/events.md) - serverUi가 hello·event-list 결과(EventService.list)로 채운다.
    this.events = [];
    this.eventBadge = () => false; // serverUi: 받을 수 있는 이벤트가 있으면 메뉴 이벤트 버튼 빨간 점
    this._eventDetailId = null; // 상세 팝업에 띄운 이벤트 id
    this._eventMsg = null; // 상세 팝업 실패 reason(버튼 위 빨간 한 줄)
    this._banners = new Map(); // 원격 배너 URL -> { img } (한 번만 받는다, 실패·크기 다름 = img null)
    this._periodCache = new Map(); // `${id}|${loc}|${withTime}` -> 기간 글자
    this._eventBodyWrap = null; // { key, lines }
    this._aboutWrap = null; // { key, lines } - 배율·언어가 같으면 줄바꿈 결과를 다시 쓴다.
    this._helpImages = {}; // 이름 -> 로드 상태(도움말을 처음 열 때 그 쪽 그림만 불러온다).
    this.mailBadge = () => false; // main.js: 서버가 켜져 있으면 "안 받은 우편 있음"
    // 임무(src/game/missions.js) - main.js가 { view(), badge(), markSeen() }을 꽂는다. null = 임무 없음(버튼 안 그림).
    this.missions = null;
    this._msn = { tab: 'daily', chip: 'all', scroll: 0, chipScroll: 0 }; // 임무 팝업 탭·업적 갈래 칩·업적 목록 스크롤·칩 줄 가로 스크롤(basis px)
    this.update = null; // main.js: src/game/appUpdate.js appUpdate - 업데이트 팝업 문구·버전
    this.updateRow = () => null; // main.js: 받을 수 있는 새 버전 표시 문자열(설정 빨간 점·게임 정보 줄) | null
    this.attendanceBadge = () => true; // main.js: 서버가 켜져 있으면 "오늘 받을 수 있음"
    // 서버(출석·우편·플레이어 코드) - main.js가 채운다. null = 서버 꺼짐(출석·우편은 예전 자리 팝업).
    // { att: { status, busy } | null, mail: { list, reason, busy } | null, coupon: { busy } | null, playerCode: () => string|null } - 기능 스위치가 꺼진 것은 null
    this.server = null;
    this.aboutNotice = null; // { key, until } 플레이어 코드 줄에 잠깐 띄우는 글(복사했어요 등)
    this.popupAd = () => false; // main.js: 이벤트 팝업에 광고 칸을 그릴지(caps.popupBanner + 광고 제거 없음)
    this.popupAdDebug = () => false; // main.js: 테스트 광고면 배너 목표 위치 테두리(실기기 위치 확인용)
    this.itemIcons = () => null; // main.js: renderer.itemAssets.icons(아이템 팩, 하단 바와 같은 그림)
    this._toast = null; // { text, until, game } 메뉴 한 줄 알림 - until은 처음 그려질 때 정한다. game = 전투 scene 위에도 그린다
    this.mine = () => null; // main.js: 광산 입구 { locked, badge, floor } | null(설정 없음 - 버튼 안 그림)
    this.normalFloor = () => null; // main.js: 일반 모드로 들어가면 이어 할 층(버튼 둘째 줄)
    this.compStatus = null; // main.js compStatus() - 경쟁 모드 버튼(열림·남은 입장·잠김 이유)
    this.compLaunch = null; // config/ranking.json launch - 출시 기념 안내 팝업 글자(main.js)

    // 겨울 연출(winter.js 기간 판정) - 기간 밖·꺼짐이면 이미지도 안 받는다.
    loadWinter().then((w) => w && this.bgLayers.setWinter(w));
    fetchJson('assets/menu/manifest.json').then((m) => {
      this.manifest = m;
      // 받침대 반복 조각은 배경 조각과 같은 시계·규칙이라 pieces 끝에 붙인다(배경 조각 다음, sparks 전).
      const idles = [m?.altarInventory?.idle, m?.vaultChest?.idle].filter(Boolean);
      if (m?.background) m.background.pieces = [...(m.background.pieces ?? []), ...idles];
      this.bgLayers.setManifest(m?.background);
      loadImage(`assets/menu/${this._chest().open.file}`).then((s) => {
        this._chestOpenImg = s;
      });
      // 원석 위 왕관·오라·누름·시즌 소용돌이·이름판 아이콘(manifest.symbols) - file은 assets/ 기준.
      const sy = m?.symbols ?? {};
      const files = [...Object.values(sy.rankCrown?.sheets ?? {}), ...Object.values(sy.rankAura?.sheets ?? {}), sy.crystalTap, sy.seasonSwirl].map((x) => x?.file);
      if (sy.plateIcons) files.push(sy.plateIcons.icon_crown.split(' ')[0]);
      for (const f of files) if (f) loadImage(`assets/${f}`).then((s) => this._sym.set(f, s));
      for (const r of [m?.altarRune?.idle, m?.altarRune?.tap]) if (r) loadImage(`assets/menu/${r.file}`).then((s) => this._sym.set(r.file, s));
    });
    loadImage('assets/menu/menu_bg.png').then((s) => {
      this.bg = s;
    });
  }

  _layout() {
    const L = { ...DEFAULT_LAYOUT, ...this.manifest?.layoutA_screenPx };
    if (this.serverInBuild !== false) return L;
    // 서버 없는 빌드(itch·스테이징): 출석·이벤트·우편 칸을 빼고 임무를 맨 위 칸으로.
    const { attendance, event, mail, ...rest } = L;
    return { ...rest, missions: attendance };
  }

  // 모드 팝업 높이 - 서버 없는 빌드는 경쟁 모드 줄이 없어 그만큼 낮다.
  _modeH() {
    return POPUP_SIZES.mode[1] - (this.serverInBuild === false ? MODE.competitive[1] - MODE.normal[1] : 0);
  }

  _altar() {
    return this.manifest?.altarInventory ?? DEFAULT_ALTAR;
  }

  _chest() {
    return this.manifest?.vaultChest ?? DEFAULT_CHEST;
  }

  // 열기 연출 길이(ms) - 이만큼 지나면 main.js가 보관함 팝업을 연다.
  chestOpenMs() {
    return this._chest().open.frameMs.reduce((a, b) => a + b, 0);
  }

  // 열기 연출 프레임(1→2→3, 끝나면 3에 머문다)을 idle 조각 위에 덮어 그린다.
  _drawChestOpen(ctx, offsetX, offsetY, scale, nowMs) {
    if (this.chestOpenAt == null || !ready(this._chestOpenImg)) return;
    const { idle, open } = this._chest();
    let frame = 1;
    for (let left = nowMs - this.chestOpenAt; frame < open.frameMs.length - 1 && left >= open.frameMs[frame]; frame++) left -= open.frameMs[frame];
    ctx.drawImage(this._chestOpenImg.img, frame * idle.w, 0, idle.w, idle.h, offsetX + idle.x * scale, offsetY + idle.y * scale, idle.w * scale, idle.h * scale);
  }

  _crystal() {
    return this._altar().crystalReserved_screenPx ?? DEFAULT_ALTAR.crystalReserved_screenPx;
  }

  // 누름 연출 길이(ms) - 이만큼 지나면 main.js가 랭킹 팝업을 연다. 시트 정보가 없으면 0(바로 열기).
  crystalTapMs() {
    const tap = this.manifest?.symbols?.crystalTap;
    return tap ? tap.frames * tap.frameMs : 0;
  }

  // 제단 문양 탭 연출 길이(ms) - 시트 정보가 없으면 0(바로 열기).
  altarTapMs() {
    return this.manifest?.altarRune?.tap?.openAfterMs ?? 0;
  }

  // 탭 연출이 끝난 첫 호출에만 true(연출을 끝낸다) - main.js가 이때 정비 팝업을 연다.
  altarTapDone(nowMs) {
    if (this.altarTapAt == null || nowMs < this.altarTapAt + this.altarTapMs()) return false;
    this.altarTapAt = null;
    return true;
  }

  // 가로 한 줄 시트의 frame번째 칸을 네이티브 (x, y)에.
  _runeFrame(place, meta, frame) {
    const st = this._sym.get(meta.file);
    if (ready(st)) this._ctx.drawImage(st.img, frame * meta.w, 0, meta.w, meta.h, ...place(meta.x, meta.y, meta.w, meta.h));
  }

  // 제단 패널 문양(altarRune): 받침대 idle 조각 다음에 은은한 idle, 탭하면 그 위에 tap 한 번.
  _drawRune(place) {
    const rune = this.manifest?.altarRune;
    if (!rune) return;
    this._runeFrame(place, rune.idle, Math.floor(this._now / rune.idle.frameMs) % rune.idle.frames);
    if (this.altarTapAt == null) return;
    const f = Math.floor((this._now - this.altarTapAt) / rune.tap.frameMs);
    if (f >= 0 && f < rune.tap.frames) this._runeFrame(place, rune.tap, f);
  }

  // 시트의 frame번째 칸을 네이티브 (x, y)에.
  // 랭킹 내 기록 카드가 쓰는 왕관 시트(0프레임) - { img, w, h } | null.
  crownSheet(metal) {
    const sheets = this.manifest?.symbols?.rankCrown?.sheets;
    const meta = sheets?.[metal] ?? sheets?.iron;
    const st = meta && this._sym.get(meta.file);
    return ready(st) ? { img: st.img, w: meta.w, h: meta.h } : null;
  }

  _symFrame(ctx, place, meta, frame, x, y) {
    const st = this._sym.get(meta.file);
    if (!ready(st)) return;
    ctx.drawImage(st.img, (frame % meta.cols) * meta.w, Math.floor(frame / meta.cols) * meta.h, meta.w, meta.h, ...place(x, y, meta.w, meta.h));
  }

  // 배경 조각(원석) 다음·불씨 전: 오라 -> 왕관 -> (누를 때) crystal_tap -> (새 시즌) season_swirl. 전부 원석과 같이 둥실거린다.
  _drawSymbols(place) {
    this._drawRune(place);
    const sy = this.manifest?.symbols;
    if (!sy) return;
    const ctx = this._ctx;
    const now = this._now;
    const bob = bobAt(now);
    const metal = this.crown();
    const tap = sy.crystalTap;
    const tapFrame = this.crystalTapAt == null ? -1 : Math.min(tap.frames - 1, Math.max(0, Math.floor((now - this.crystalTapAt) / tap.frameMs)));
    const aura = sy.rankAura.sheets[metal]; // iron은 오라 없음
    if (aura) this._symFrame(ctx, place, aura, Math.floor(now / sy.rankAura.frameMs) % aura.frames, sy.rankAura.x, sy.rankAura.y + bob);
    const crown = sy.rankCrown;
    const sheet = crown.sheets[metal] ?? crown.sheets.iron;
    this._symFrame(ctx, place, sheet, crown.seq[Math.floor(now / crown.frameMs) % crown.seq.length], crown.x, crown.y + bob + (TAP_LIFT[tapFrame] ?? 0));
    if (tapFrame >= 0) this._symFrame(ctx, place, tap, tapFrame, tap.x, tap.y + bob);
    if (this.swirlAt != null) {
      const sw = sy.seasonSwirl;
      const f = Math.floor((now - this.swirlAt) / sw.frameMs);
      if (f >= sw.frames) this.swirlAt = null;
      else if (f >= 0) this._symFrame(ctx, place, sw, f, sw.x, sw.y + bob);
    }
  }

  // 화면 px -> manifest 좌표계(540x960) 사각형 변환. draw()가 매 프레임 _transform을
  // 갱신하므로, 그 프레임의 pointerdown도 같은 값을 쓴다(레이아웃이 바뀐 다음 프레임에만 어긋날 수 있음).
  _toScreen([x, y, w, h]) {
    const { offsetX, offsetY, k } = this._transform;
    return { x: offsetX + x * k, y: offsetY + y * k, width: w * k, height: h * k };
  }

  draw(ctx, width, height, playerState, nowMs = 0, assets = null) {
    ctx.fillStyle = FALLBACK_BG;
    ctx.fillRect(0, 0, width, height);
    if (width <= 0 || height <= 0) return;

    this._assets = assets;
    const { offsetX, offsetY, scale } = this._setTransform(width, height);

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    this._drawBackground(ctx, offsetX, offsetY, scale, nowMs);
    this._drawChestOpen(ctx, offsetX, offsetY, scale, nowMs);
    this._drawUi(ctx, playerState);
    if (this.popup !== 'missions') this._drawToast(ctx, nowMs);
    if (this.popup) this._drawPopup(ctx, width, height);
    if (this.popup === 'missions') this._drawToast(ctx, nowMs); // 임무 팝업 받기 실패·오프라인 안내는 팝업 위에
    ctx.restore();
    this._syncCouponInput(ctx.canvas);
    this._syncDeleteInput(ctx.canvas);
  }

  // 메뉴 한 줄 알림(예: 받지 못한 보상 복구). 타이틀에서 불려도 메뉴가 보일 때부터 TOAST.ms 동안.
  // top = 화면 위쪽(팝업 카드 위)에 띄운다.
  showToast(text, game = false, top = false) {
    this._toast = { text, until: null, game, top };
  }

  _drawToast(ctx, nowMs) {
    const tt = this._toast;
    if (!tt) return;
    tt.until ??= nowMs + TOAST.ms;
    if (nowMs >= tt.until) {
      this._toast = null;
      return;
    }
    this._text(ctx, tt.text, BASIS_W / 2, tt.top ? TOAST.topY : TOAST.y, { size: 15, align: 'center', color: COLORS.title });
  }

  // 메뉴 밖(전투 scene)에서 종료 확인 모달만 위에 덮어 그린다 - 입력도 같은 handlePointerDown으로 받는다.
  drawPopupOnly(ctx, width, height, assets = null, nowMs = 0) {
    if ((!this.popup && !this._toast?.game) || width <= 0 || height <= 0) return;
    this._assets = assets;
    this._setTransform(width, height);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    if (this._toast?.game) this._drawToast(ctx, nowMs);
    if (this.popup) this._drawPopup(ctx, width, height);
    ctx.restore();
  }

  _setTransform(width, height) {
    const scale = Math.min(width / NATIVE_W, height / NATIVE_H);
    const offsetX = (width - NATIVE_W * scale) / 2;
    const offsetY = (height - NATIVE_H * scale) / 2;
    const k = scale / DRAW_SCALE;
    this._transform = { offsetX, offsetY, k };
    this._ak = ASSET_SCALE * k; // 에셋 1배 파일 -> 화면 배율.
    return { offsetX, offsetY, scale };
  }

  _drawBackground(ctx, offsetX, offsetY, scale, nowMs) {
    this._ctx = ctx;
    this._now = nowMs;
    if (this.bgLayers.draw(ctx, offsetX, offsetY, scale, nowMs, this._drawSymbols)) return;
    if (ready(this.bg)) {
      drawImageSnapped(ctx, this.bg.img, offsetX, offsetY, NATIVE_W * scale, NATIVE_H * scale);
    }
  }

  // ---- 그리기 헬퍼 (모두 basis(540x960) 좌표를 받는다) ----

  // 9-slice. 이미지/슬라이스가 없으면 false(호출부가 색 도형으로 폴백).
  _nine(ctx, path, basisRect) {
    const state = getUi(this._assets, path);
    const slice = getUiMeta(this._assets, path)?.slice;
    if (!uiReady(state) || !slice) return false;
    const r = this._toScreen(basisRect);
    drawNine(ctx, state.img, slice, r.x, r.y, r.width, r.height, this._ak);
    return true;
  }

  // 원본 크기 그대로(화면 2배)인 고정 이미지. (bx, by) = 왼쪽 위 basis 좌표.
  _sprite(ctx, path, bx, by, alpha = 1) {
    const state = getUi(this._assets, path);
    if (!uiReady(state)) return false;
    const { offsetX, offsetY, k } = this._transform;
    if (alpha !== 1) ctx.globalAlpha = alpha;
    drawImageSnapped(ctx, state.img, offsetX + bx * k, offsetY + by * k, state.img.width * this._ak, state.img.height * this._ak);
    if (alpha !== 1) ctx.globalAlpha = 1;
    return true;
  }

  // sizePx = basis 기준 글자 크기(540x960에서의 px). y는 글자 가운데.
  _text(ctx, text, bx, by, { size = 11, color = COLORS.bone, align = 'left', outline = true } = {}) {
    const { offsetX, offsetY, k } = this._transform;
    ctx.font = getFontString(size * k);
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    drawText(ctx, text, offsetX + bx * k, offsetY + by * k, { outline, outlineColor: COLORS.outline, outlineWidth: Math.max(1, 1.5 * k) });
  }

  // basis 좌표계에서 잰 글자 폭(아이콘과 함께 가운데 정렬할 때 쓴다).
  _measure(ctx, text, size) {
    const { k } = this._transform;
    ctx.font = getFontString(size * k);
    return textWidth(ctx, text) / k;
  }

  // 에셋이 아직 없을 때의 폴백 도형(로딩 중/파일 누락) - 자리와 터치 영역은 그대로 보인다.
  _panel(ctx, basisRect, bg, border) {
    const r = this._toScreen(basisRect);
    ctx.fillStyle = COLORS.outline;
    ctx.fillRect(r.x, r.y, r.width, r.height);
    const inset = Math.max(1, Math.min(r.width, r.height) * 0.04);
    ctx.fillStyle = bg;
    ctx.fillRect(r.x + inset, r.y + inset, r.width - inset * 2, r.height - inset * 2);
    ctx.strokeStyle = border;
    ctx.lineWidth = Math.max(1, inset);
    ctx.strokeRect(r.x + inset * 1.5, r.y + inset * 1.5, r.width - inset * 3, r.height - inset * 3);
  }

  // ---- 메뉴 본체 ----

  _drawUi(ctx, playerState) {
    const layout = this._layout();
    this._drawCurrencyBar(ctx, playerState);
    if (layout.attendance) this._drawIconButton(ctx, 'attendance', layout.attendance, COLORS.gold, this.attendanceBadge());
    if (layout.event) this._drawIconButton(ctx, 'event', layout.event, COLORS.purple, this.eventBadge());
    if (layout.mail) this._drawIconButton(ctx, 'mail', layout.mail, COLORS.bone, this.mailBadge());
    if (this.missions) this._drawIconButton(ctx, 'missions', layout.missions, COLORS.gold, this.missions.badge()); // 빨간 점 = 받을 상자·업적 또는 오늘 아직 안 열어 봄
    this._drawIconButton(ctx, 'settings', layout.settings, COLORS.bg3, !!this.updateRow());
    this._drawIconButton(ctx, 'shop', layout.shop, COLORS.blue, false);
    const mine = this.mine();
    if (mine) {
      this._drawIconButton(ctx, 'mine', layout.mine, COLORS.gold, !mine.locked && mine.badge);
      if (mine.locked) this._sprite(ctx, 'icons/lock.png', layout.mine[0] + 22, layout.mine[1] + 22); // 잠김: 오른쪽 아래에 자물쇠
    }
    this._drawPlayButton(ctx);
    const inv = playerState?.inventory;
    const floor = playerState?.bestFloor ?? 1;
    this._drawPlate(ctx, this._altar().plate_screenPx, 'altar', 'menu.prep', this.altarBadge());
    // 빨간 점: 새 아이템 / 빈 칸에 넣을 아이템.
    this._drawPlate(ctx, this._chest().plate_screenPx, 'chest', 'menu.inventory', !!inv && (inv.hasUnseenItems(floor) || inv.hasFillableSlot(floor)));
    this._drawPlate(ctx, RANKING_PLATE, 'crystal', 'menu.ranking', false, this._sym.get(this.manifest?.symbols?.plateIcons?.icon_crown.split(' ')[0]));
  }

  // 이름판(정비·보관함·랭킹 공통): plate 9-slice + 글자 18 + 오른쪽 위 빨간 점. 누르는 동안 이름판만 1px 아래로.
  // icon(로드 상태) = 글자 앞 아이콘(화면 2배) - 아이콘 + 간격 + 글자를 묶어 가운데.
  _drawPlate(ctx, [px, py, pw, ph], id, key, badge, icon = null) {
    // 글자(18)가 틀에 닿아서 가운데 기준으로 조금 키운다(세 이름판 공통).
    const [x, y0, w, h] = [px - PLATE_GROW_X, py - PLATE_GROW_Y, pw + PLATE_GROW_X * 2, ph + PLATE_GROW_Y * 2];
    const y = y0 + (this._pressed === id ? 1 : 0);
    if (!this._nine(ctx, 'menu/plate.png', [x, y, w, h])) this._panel(ctx, [x, y, w, h], COLORS.bg2, COLORS.bg3);
    if (ready(icon)) {
      const iw = icon.img.width * ASSET_SCALE;
      const ih = icon.img.height * ASSET_SCALE;
      const left = Math.round(x + (w - iw - PLATE_ICON_GAP - this._measure(ctx, t(key), 18)) / 2);
      const { offsetX, offsetY, k } = this._transform;
      drawImageSnapped(ctx, icon.img, offsetX + left * k, offsetY + Math.round(y + (h - ih) / 2) * k, iw * k, ih * k);
      this._text(ctx, t(key), left + iw + PLATE_ICON_GAP, y + h / 2 + 1, { size: 18 });
    } else this._text(ctx, t(key), x + w / 2, y + h / 2 + 1, { size: 18, align: 'center' }); // +1 = 글자만 1px 아래
    if (badge) this._sprite(ctx, 'menu/badge.png', x + w - 10, y0 - 6);
  }

  _drawCurrencyBar(ctx, playerState) {
    const bar = this._layout().currencyBar;
    if (!this._nine(ctx, 'menu/plate.png', bar)) this._panel(ctx, bar, COLORS.bg2, COLORS.bg3);

    const [bx, by, , bh] = bar;
    const midY = by + bh / 2;
    for (const item of BAR_ITEMS) {
      this._sprite(ctx, item.icon, bx + item.iconX, midY - 16);
      this._nine(ctx, 'menu/inset.png', [bx + item.boxX, by + BAR_BOX_Y, item.boxW, BAR_BOX_H]);
      const value = Number(playerState?.[item.key] ?? 0);
      this._text(ctx, item.key === 'gold' ? formatNum(value) : value.toLocaleString('en-US'), bx + item.boxX + item.boxW - 5, midY, { align: 'right' });
    }
  }

  _drawIconButton(ctx, id, basisRect, fallbackBorder, badge) {
    const suffix = this._pressed === id ? '_pressed' : '';
    if (!this._sprite(ctx, `menu/btn_${id}${suffix}.png`, basisRect[0], basisRect[1])) {
      this._panel(ctx, basisRect, COLORS.bg2, fallbackBorder);
      this._text(ctx, t(`menu.icon.${id}`), basisRect[0] + basisRect[2] / 2, basisRect[1] + basisRect[3] / 2, { size: 10, align: 'center' });
    }
    // badge는 버튼 오른쪽 위로 (+36, -4) 화면 px (assets/ui/menu/README.md).
    if (badge) this._sprite(ctx, 'menu/badge.png', basisRect[0] + 36, basisRect[1] - 4);
  }

  get _missionScroll() {
    return this._msn.scroll;
  }

  set _missionScroll(v) {
    this._msn.scroll = v;
  }

  get _missionChipScroll() {
    return this._msn.chipScroll;
  }

  set _missionChipScroll(v) {
    this._msn.chipScroll = v;
  }

  _drawPlayButton(ctx) {
    const rect = this._layout().playButton;
    const down = this._pressed === 'play';
    if (!this._nine(ctx, `menu/btn_play${down ? '_pressed' : ''}.png`, rect)) this._panel(ctx, rect, COLORS.gold, HUD_CONFIG.text.title);

    const [x, y, w, h] = rect;
    const label = t('menu.play');
    const labelW = this._measure(ctx, label, 22);
    const glyphW = 20; // play_glyph 10x12 -> 화면 20x24
    const gap = 10;
    const startX = x + (w - (glyphW + gap + labelW)) / 2;
    const cy = y + h / 2 + (down ? 4 : 0); // 눌림: 글자/아이콘만 4px 아래로.
    this._sprite(ctx, 'menu/play_glyph.png', startX, cy - 12);
    this._text(ctx, label, startX + glyphW + gap, cy, { size: 22, color: COLORS.outline, align: 'left', outline: false });
    if (this.compBadge()) this._sprite(ctx, 'menu/badge.png', x + w - 10, y - 6);
  }

  // ---- 팝업 ----

  // 팝업 카드(basis 540x960 가운데 정렬) - 종류별로 크기가 다르다.
  _popupCardBasis() {
    const [w, h0] = POPUP_SIZES[this.popup] ?? [400, 200];
    let h = this.popup === 'settings' ? this._settingsLayout().h + WEB_NOTE_H : this.popup === 'mode' ? this._modeH() : h0;
    if (this.popup === 'notify' && notify.perm === 'denied') h += PUSH.warnH;
    if (this.popup === 'saveConflict' && (this.conflict?.cancel || this.conflict?.later)) h += CONFLICT_CANCEL_H;
    if (this.popup === 'story') h = LANG.y + Math.max(1, this._storyButtons().length) * LANG.rowH + LANG.bottom;
    if (this.server?.att && this.popup === 'attendance') h = ATT.claim[1] + ATT.claim[3] + 32;
    if (this.server?.mail && this.popup === 'mail') h = MAIL.y + MAIL.rows * MAIL.rowH + 24;
    return [(BASIS_W - w) / 2, (BASIS_H - h) / 2, w, h];
  }

  // 닫기 버튼: 그림은 16x16(화면 32), 터치 영역은 44x44로 넓게.
  _closeRects(card) {
    const imgX = card[0] + card[2] - 46;
    const imgY = card[1] + 14;
    return { imgX, imgY, hit: [imgX + 16 - 22, imgY + 16 - 22, 44, 44] };
  }

  _drawPopup(ctx, width, height) {
    ctx.fillStyle = COLORS.overlay;
    ctx.fillRect(screen.full.x, screen.full.y, screen.full.width, screen.full.height); // 블리드까지

    const card = this._popupCardBasis();
    if (!this._nine(ctx, 'menu/popup_menu.png', card)) this._panel(ctx, card, '#221c2b', COLORS.bg3);

    const [cx, cy, cw] = card;
    // 문장(48x48)을 윗변 가운데에 반쯤 걸쳐서. 전용 문장이 없는 팝업은 설정 문장을 쓴다. 제목은 금색 #f2d264.
    const pk = this._popupKey();
    const own = ['mode', 'coupon', 'attendance', 'event', 'mail', 'missions'].includes(pk);
    const emblem = `menu/emblem_${own ? pk : 'settings'}.png`;
    if (!this._sprite(ctx, emblem, cx + cw / 2 - 24, cy - 24)) this._sprite(ctx, 'menu/emblem_settings.png', cx + cw / 2 - 24, cy - 24);
    const title = this.popup === 'missions' ? t('missions.title') : t(`menu.${this._popupKey()}.title`);
    this._text(ctx, title, cx + cw / 2, cy + 52, { size: 22, color: COLORS.title, align: 'center' });

    const close = this._closeRects(card);
    if (!this._mustPick()) this._sprite(ctx, `menu/btn_close${this._pressed === 'close' ? '_pressed' : ''}.png`, close.imgX, close.imgY);

    if (this.popup === 'mode') this._drawModePopup(ctx, card);
    else if (this.popup === 'settings') this._drawSettingsPopup(ctx, card);
    else if (this.popup === 'notify') this._drawNotifyPopup(ctx, card);
    else if (this.popup === 'language') for (const btn of this._languageButtons()) this._drawRowButton(ctx, card, btn);
    else if (this.popup === 'help') this._drawHelpPopup(ctx, card);
    else if (this.popup === 'story') for (const btn of this._storyButtons()) this._drawRowButton(ctx, card, btn);
    else if (this.popup === 'about') this._drawAboutPopup(ctx, card);
    else if (this.popup === 'exit') this._drawExitPopup(ctx, card);
    else if (this.popup === 'attendance' && this.server?.att) this._drawAttendancePopup(ctx, card);
    else if (this.popup === 'mail' && this.server?.mail) this._drawMailPopup(ctx, card);
    else if (this.popup === 'mailDetail' && this.server?.mail) this._drawMailDetail(ctx, card);
    else if (this.popup === 'coupon') this._drawCouponPopup(ctx, card);
    else if (this.popup === 'eventDetail') this._drawEventDetail(ctx, card);
    else if (this.popup === 'saveConflict') this._drawSaveConflictPopup(ctx, card);
    else if (this.popup === 'account' && this.account) this._drawAccountPopup(ctx, card);
    else if (this.popup === 'deleteAccount' && this.account) this._drawDeleteAccountPopup(ctx, card);
    else if (this.popup === 'linkNudge') this._drawNudgePopup(ctx, card);
    else if (this.popup === 'updateForce' || this.popup === 'updateRecommend' || this.popup === 'updateReady') this._drawUpdatePopup(ctx, card);
    else if (this.popup === 'compLaunch') this._drawCompLaunchPopup(ctx, card);
    else if (this.popup === 'missions' && this.missions) drawMissionsPopup(this, ctx, card, this.missions.view(), this._msn);
    else if (this.popup === 'pushAsk') this._drawPushAsk(ctx, card);
    else if (this.popup === 'pushRecheck' || this.popup === 'pushAdConfirm') this._drawPushTwo(ctx, card);
    else this._drawPlaceholderPopup(ctx, card);
  }

  // ---- 서버 팝업(출석·우편) ----

  // 서버 응답 상태 한 줄(불러오는 중 / 연결이 필요해요 / 잠시 후 다시). 그린 게 있으면 true.
  _drawNetState(ctx, [cx, cy, cw], loaded, reason) {
    if (loaded && !reason) return false;
    const key = !loaded ? 'net.loading' : reason === 'offline' ? 'net.needNet' : 'net.error';
    this._text(ctx, t(key), cx + cw / 2, cy + 160, { size: 15, align: 'center' });
    return true;
  }

  // 보상 묶음 -> 줄 목록 ['다이아 10', '무지개 1'].
  _bundleLines(b) {
    const out = [];
    if (b?.gold) out.push(`${t('reward.gold')} ${formatNum(b.gold)}`);
    if (b?.diamonds) out.push(`${t('reward.diamonds')} ${b.diamonds}`);
    for (const [id, n] of Object.entries(b?.items ?? {})) out.push(`${t(`item.name.${id}`)} ${n}`);
    if (b?.spiritStones) out.push(`${t('spirit.stone')} ${b.spiritStones}`);
    return out;
  }

  // 보상 아이콘(32x32 자리): 골드·다이아는 UI 팩, 아이템은 아이템 팩(14x14 -> x2, 가운데). 못 그리면 회색 자리.
  _bundleIcon(ctx, b, bx, by) {
    const icon = b?.diamonds ? 'icons/diamond.png' : b?.gold ? 'icons/gold.png' : b?.spiritStones && !b.items ? 'icons/spirit_stone.png' : null;
    if (icon && this._sprite(ctx, icon, bx, by)) return;
    const st = icon ? null : this.itemIcons()?.get(Object.keys(b?.items ?? {})[0]);
    if (uiReady(st)) {
      const { offsetX, offsetY, k } = this._transform;
      const w = st.img.width * ASSET_SCALE;
      const h = st.img.height * ASSET_SCALE;
      drawImageSnapped(ctx, st.img, offsetX + (bx + (32 - w) / 2) * k, offsetY + (by + (32 - h) / 2) * k, w * k, h * k);
      return;
    }
    const r = this._toScreen([bx, by, 32, 32]);
    ctx.fillStyle = PLACEHOLDER;
    ctx.fillRect(r.x, r.y, r.width, r.height);
  }

  // 출석 칸 글자 줄: 칸 폭을 넘는 줄은 획득 팝업과 같은 splitName으로 두 줄. 보상표·언어·배율이 바뀔 때만 다시 잰다.
  _attLines(ctx, rewards, i) {
    const key = `${getLocale()}|${this._transform.k}`;
    if (this._attLinesOf !== rewards || this._attLinesKey !== key) {
      this._attLinesOf = rewards;
      this._attLinesKey = key;
      this._attLinesCache = rewards.map((b) => this._bundleLines(b).flatMap((line) => splitName(line, ATT.cellW, (s) => this._measure(ctx, s, 10))));
    }
    return this._attLinesCache[i];
  }

  _attCell(card, i) {
    const row = i < 4 ? 0 : 1;
    const n = row ? 3 : 4;
    const col = row ? i - 4 : i;
    const x0 = (card[2] - (n * ATT.cellW + (n - 1) * ATT.gap)) / 2;
    return [card[0] + x0 + col * (ATT.cellW + ATT.gap), card[1] + ATT.rowY[row], ATT.cellW, ATT.cellH];
  }

  _drawAttendancePopup(ctx, card) {
    const s = this.server.att.status;
    if (this._drawNetState(ctx, card, !!s, s && !s.ok ? s.reason : null)) return;
    const todayIdx = s.claimedToday ? -1 : s.days; // 오늘 받을 칸(0부터)
    s.rewards.forEach((b, i) => {
      const r = this._attCell(card, i);
      if (!this._nine(ctx, 'panels/panel_inset.png', r)) this._panel(ctx, r, COLORS.bg2, COLORS.bg3);
      this._text(ctx, t('net.att.day', { n: i + 1 }), r[0] + r[2] / 2, r[1] + 14, { size: 11, align: 'center', color: COLORS.title });
      const lines = this._attLines(ctx, s.rewards, i);
      const n = lines.length;
      const iy = r[1] + (n > 3 ? 22 : 26); // 네 줄(영어 7일째)이면 아이콘을 4 올려 글자 자리를 만든다
      // 정령석이 있는 칸은 대표 아이콘 옆에 정령석 아이콘(32 그대로, 두 개 = 68 <= 칸 80).
      if (b.spiritStones && (b.diamonds || b.gold || b.items)) {
        this._bundleIcon(ctx, b, r[0] + r[2] / 2 - 34, iy);
        this._bundleIcon(ctx, STONE_ONLY, r[0] + r[2] / 2 + 2, iy);
      } else this._bundleIcon(ctx, b, r[0] + r[2] / 2 - 16, iy);
      const lh = n > 3 ? 11 : n > 2 ? 12 : 14; // 세 줄 이상(7일째·긴 영어 이름)이면 줄 간격만 좁혀 칸 안에
      lines.forEach((line, j) => this._text(ctx, line, r[0] + r[2] / 2, r[1] + (n > 3 ? 59 : n > 2 ? 65 : 70) + j * lh, { size: 10, align: 'center' }));
      if (i < s.days) {
        const sr = this._toScreen(r);
        ctx.fillStyle = COLORS.overlay;
        ctx.fillRect(sr.x, sr.y, sr.width, sr.height);
        this._text(ctx, t('net.att.claimed'), r[0] + r[2] / 2, r[1] + r[3] / 2, { size: 15, align: 'center', color: COLORS.title });
      } else if (i === todayIdx) {
        const sr = this._toScreen(r);
        ctx.strokeStyle = COLORS.title;
        ctx.lineWidth = Math.max(2, 2 * this._transform.k);
        ctx.strokeRect(sr.x, sr.y, sr.width, sr.height);
      }
    });
    if (s.streakGoal > 0) this._drawAttStreak(ctx, card, s);
    const can = !s.claimedToday && !this.server.att.busy;
    const r = [card[0] + ATT.claim[0], card[1] + ATT.claim[1], ATT.claim[2], ATT.claim[3]];
    const down = this._pressed === 'attClaim';
    const img = can ? `buttons/btn_primary${down ? '_pressed' : ''}.png` : 'buttons/btn_secondary.png';
    if (!this._nine(ctx, img, r)) this._panel(ctx, r, COLORS.bg2, COLORS.bg3);
    this._text(ctx, t(s.claimedToday ? 'net.att.tomorrow' : 'net.att.claim'), r[0] + r[2] / 2, r[1] + r[3] / 2 + (down ? 2 : 0), { size: 15, align: 'center' });
  }

  // 연속 출석 줄(옛 서버 = streakGoal 없음이면 안 그린다). 점 = 이번 7일 중 채운 날, 7의 배수 날 받은 당일은 전부 금색.
  _drawAttStreak(ctx, card, s) {
    const goal = s.streakGoal;
    const n = s.streak ?? 0;
    const x = card[0] + ATT.streakRow[0];
    const cy = card[1] + ATT.streakRow[1] + 16;
    const right = x + ATT.streakRow[2];
    this._text(ctx, t('net.att.streak', { n }), x, cy, { size: 11, color: COLORS.title });
    const filled = s.claimedToday && n > 0 && n % goal === 0 ? goal : n % goal;
    const dx = card[0] + (card[2] - (goal * ATT.dot + (goal - 1) * ATT.dotGap)) / 2;
    for (let i = 0; i < goal; i++) {
      const o = this._toScreen([dx + i * (ATT.dot + ATT.dotGap) - 2, cy - ATT.dot / 2 - 2, ATT.dot + 4, ATT.dot + 4]);
      ctx.fillStyle = COLORS.outline;
      ctx.fillRect(o.x, o.y, o.width, o.height);
      const d = this._toScreen([dx + i * (ATT.dot + ATT.dotGap), cy - ATT.dot / 2, ATT.dot, ATT.dot]);
      ctx.fillStyle = i < filled ? STREAK_DOT.on : STREAK_DOT.off;
      ctx.fillRect(d.x, d.y, d.width, d.height);
    }
    // 보너스 아이콘: _bundleIcon은 묶음당 하나라 재화·아이템을 하나짜리 묶음으로 나눠 둔다(보상표가 바뀔 때만 다시 만든다).
    const b = s.streakBonus;
    if (this._streakIconsOf !== b) {
      this._streakIconsOf = b;
      this._streakIcons = [
        ...(b?.gold ? [{ gold: b.gold }] : []),
        ...(b?.diamonds ? [{ diamonds: b.diamonds }] : []),
        ...Object.keys(b?.items ?? {}).map((id) => ({ items: { [id]: b.items[id] } })),
        ...(b?.spiritStones ? [{ spiritStones: b.spiritStones }] : []),
      ];
    }
    const icons = this._streakIcons;
    for (let i = 0; i < icons.length; i++) {
      const ix = right - (icons.length - i) * 36 + 4;
      this._bundleIcon(ctx, icons[i], ix, cy - 16);
      if (icons[i].spiritStones) this._text(ctx, String(icons[i].spiritStones), ix + 32, cy + 12, { size: 10, align: 'right', color: COLORS.title }); // 정령석 수량(아이콘 오른쪽 아래)
    }
    // 안내: 남은 날 수 = 오늘 받을 것까지 포함. 1일 남았고 아직 안 받았으면 "오늘 받으면".
    const left = goal - (n % goal);
    const ty = card[1] + ATT.streakRow[1] + 42;
    const tx = card[0] + card[2] / 2;
    if (!s.claimedToday && left === 1) this._text(ctx, t('net.att.streakToday'), tx, ty, { size: 11, align: 'center', color: COLORS.title });
    else if (!s.claimedToday && s.streakBroken) this._text(ctx, t('net.att.streakBroken'), tx, ty, { size: 11, align: 'center', color: COLORS.dim });
    else this._text(ctx, t('net.att.streakLeft', { n: left }), tx, ty, { size: 11, align: 'center' });
  }

  // 우편 목록 보기 영역(basis) = MAIL.rows줄.
  _mailView(card) {
    return [card[0] + 24, card[1] + MAIL.y, card[2] - 48, MAIL.rows * MAIL.rowH - 8];
  }

  // 보기 영역에 걸친 줄만(스크롤 범위도 여기서 자른다 - 그리기·누르기가 같은 자리를 쓴다).
  _mailRows(card) {
    const list = this.server.mail.list ?? [];
    const view = this._mailView(card);
    this._mailScroll = Math.max(0, Math.min(this._mailScroll, list.length * MAIL.rowH - 8 - view[3]));
    const rows = [];
    for (let i = 0; i < list.length; i++) {
      const y = view[1] + i * MAIL.rowH - this._mailScroll;
      if (y + MAIL.rowH - 8 <= view[1] || y >= view[1] + view[3]) continue;
      const row = [view[0], y, view[2], MAIL.rowH - 8];
      rows.push({ m: list[i], row, btn: [row[0] + MAIL.claim[0] - 24, row[1] + MAIL.claim[1], MAIL.claim[2], MAIL.claim[3]] });
    }
    return rows;
  }

  // 공지 우편 제목 = 보상 줄 자리까지 두 줄(넘치면 둘째 줄 끝 …). 제목·언어가 그대로면 지난 결과를 쓴다.
  _mailTitleLines(ctx, m, maxW) {
    const text = localized(m.title);
    const hit = this._mailWrap.get(m.id);
    if (hit?.text === text) return hit.lines;
    const all = wrapText(text, maxW, (s) => this._measure(ctx, s, 13));
    const lines = all.slice(0, 2);
    if (all.length > 2) {
      while (lines[1].length > 1 && this._measure(ctx, `${lines[1]}…`, 13) > maxW) lines[1] = lines[1].slice(0, -1);
      lines[1] += '…';
    }
    this._mailWrap.set(m.id, { text, lines });
    return lines;
  }

  _drawMailPopup(ctx, card) {
    const ms = this.server.mail;
    if (this._drawNetState(ctx, card, !!ms.list, ms.list ? null : ms.reason)) return;
    if (!ms.list.length) {
      this._text(ctx, t('net.mail.empty'), card[0] + card[2] / 2, card[1] + 160, { size: 15, align: 'center' });
      return;
    }
    const sv = this._toScreen(this._mailView(card));
    ctx.save();
    ctx.beginPath();
    ctx.rect(sv.x, sv.y, sv.width, sv.height);
    ctx.clip();
    for (const { m, row, btn } of this._mailRows(card)) {
      if (!this._nine(ctx, 'panels/panel_inset.png', row)) this._panel(ctx, row, COLORS.bg2, COLORS.bg3);
      const notice = isNoticeMail(m);
      const [l1, l2] = notice ? this._mailTitleLines(ctx, m, btn[0] - row[0] - 20) : [localized(m.title), this._bundleLines(m.bundle).join(', ')];
      this._text(ctx, l1, row[0] + 12, row[1] + 20, { size: 13 });
      if (l2) this._text(ctx, l2, row[0] + 12, row[1] + 44, notice ? { size: 13 } : { size: 11, color: COLORS.dim });
      const down = this._pressed === `mail:${m.id}`;
      const img = ms.busy ? 'buttons/btn_secondary.png' : `buttons/btn_${m.claimed ? 'secondary' : 'primary'}${down ? '_pressed' : ''}.png`;
      if (!this._nine(ctx, img, btn)) this._panel(ctx, btn, COLORS.bg2, COLORS.bg3);
      this._text(ctx, t(m.claimed ? 'net.mail.delete' : notice ? 'net.mail.ok' : 'net.mail.claim'), btn[0] + btn[2] / 2, btn[1] + btn[3] / 2 + (down ? 2 : 0), { size: 13, align: 'center' });
    }
    ctx.restore();
  }

  // ---- 공지 우편 전체 글 팝업: 목록 줄(또는 안 읽은 공지의 [확인])을 누르면 열리고, 여기 [확인]이 읽음 처리. ----

  _detailMail() {
    return this.server?.mail?.list?.find((m) => m.id === this._mailDetailId) ?? null;
  }

  _openMailDetail(m) {
    this._mailDetailId = m.id;
    this._noticeScroll = 0;
    this.popup = 'mailDetail';
  }

  // 목록에서 (x, y)를 탭한 공지 줄 -> 전체 글.
  _openMailAt(x, y) {
    for (const { m, row } of this._mailRows(this._popupCardBasis())) {
      if (!isNoticeMail(m) || !pointInRect(x, y, this._toScreen(row))) continue;
      audio.play('ui_click');
      this._openMailDetail(m);
      return;
    }
  }

  // 본문 = 제목 아래부터 [확인] 버튼 위까지.
  _mailDetailView([cx, cy, cw, ch]) {
    return [cx + (cw - EVENT_DETAIL.bodyW) / 2, cy + MAIL.y, EVENT_DETAIL.bodyW, ch - MAIL.y - EVENT_DETAIL.btnBottom - 16];
  }

  _drawMailDetail(ctx, card) {
    const m = this._detailMail();
    if (!m) {
      this.popup = 'mail'; // 그 사이 목록에서 사라짐(만료·회수)
      return;
    }
    // 줄바꿈·스크롤은 이벤트 안내 본문과 같은 것을 쓴다(캐시 키가 id라 'mail:'을 붙여 이벤트와 안 겹치게).
    this._drawNoticeBody(ctx, card, this._eventBodyLines(ctx, { id: `mail:${m.id}`, body: m.title }), this._mailDetailView(card));
    const rect = this._eventBtnRect(card);
    if (!this._nine(ctx, `buttons/btn_${this.server.mail.busy ? 'secondary' : 'primary'}.png`, rect)) this._panel(ctx, rect, COLORS.bg2, COLORS.bg3);
    this._text(ctx, t('net.mail.ok'), rect[0] + rect[2] / 2, rect[1] + rect[3] / 2, { size: 18, align: 'center' });
  }

  _drawPlaceholderPopup(ctx, card) {
    if (this.popup === 'event') return this._drawEventPopup(ctx, card);
    const [cx, cy, cw] = card;
    this._text(ctx, t(`menu.${this.popup}.body`), cx + cw / 2, cy + 110, { size: 13, align: 'center' });
  }

  // 이벤트 목록 보기 영역(basis) - 광고 칸이 있으면 그 라벨 위까지.
  _eventView(card) {
    const [cx, cy, cw, ch] = card;
    const bottom = this.popupAd() ? this._adSlotBasis(card)[1] - EVENT_AD.labelGap - EVENT_LIST.gap : cy + ch - EVENT_AD.bottom;
    return [cx + EVENT_LIST.side, cy + EVENT_LIST.viewY, cw - EVENT_LIST.side * 2, bottom - cy - EVENT_LIST.viewY];
  }

  // 이벤트 배너 줄은 보기 영역 안에서만 스크롤되고, 광고 칸은 그 아래 제자리(배너 좌표가 스크롤과 무관).
  _drawEventPopup(ctx, card) {
    const view = this._eventView(card);
    const list = this.events;
    if (!list.length) {
      this._text(ctx, t('menu.event.body'), view[0] + view[2] / 2, view[1] + view[3] / 2, { size: 13, align: 'center' });
    } else {
      const step = EVENT_LIST.rowH + EVENT_LIST.rowGap;
      // 끝의 안내 한 줄("배너를 누르면 자세히 볼 수 있어요")까지 스크롤 범위.
      const contentH = list.length * step - EVENT_LIST.rowGap + EVENT_LIST.hintH;
      this._eventScroll = Math.max(0, Math.min(this._eventScroll, contentH - view[3]));
      const sv = this._toScreen(view);
      ctx.save();
      ctx.beginPath();
      ctx.rect(sv.x, sv.y, sv.width, sv.height);
      ctx.clip();
      const rowX = view[0] + (view[2] - EVENT_ROW.w) / 2;
      for (let i = 0; i < list.length; i++) {
        const y = view[1] + i * step - this._eventScroll;
        if (y + EVENT_LIST.rowH < view[1] || y > view[1] + view[3]) continue;
        this._drawEventRow(ctx, list[i], rowX, y, true);
      }
      const hintY = view[1] + list.length * step - EVENT_LIST.rowGap - this._eventScroll + EVENT_LIST.hintH / 2;
      this._text(ctx, t('menu.event.hint'), view[0] + view[2] / 2, hintY, { size: 11, align: 'center', color: COLORS.dim });
      ctx.restore();
    }
    if (!this.popupAd()) return;
    const [cx, , cw] = card;
    const slot = this._adSlotBasis(card);
    this._text(ctx, t('menu.event.ad'), cx + cw / 2, slot[1] - EVENT_AD.labelGap, { size: 11, align: 'center', color: '#655a74', outline: false });
    if (!this._nine(ctx, 'panels/panel_inset.png', slot)) this._panel(ctx, slot, '#221c2b', '#3b3347');
    if (this.popupAdDebug()) {
      // 배너가 뜰 자리(칸 가운데 320x50 CSS px) - 실기기에서 네이티브 배너와 어긋나는지 눈으로 비교.
      const r = this._toScreen(slot);
      ctx.strokeStyle = '#ff3df2';
      ctx.lineWidth = 1;
      ctx.strokeRect(r.x + r.width / 2 - EVENT_AD.bannerW / 2 + 0.5, r.y + r.height / 2 - EVENT_AD.bannerH / 2 + 0.5, EVENT_AD.bannerW - 1, EVENT_AD.bannerH - 1);
    }
  }

  // ---- 이벤트 배너 줄·상세(docs/events.md) ----

  // 원격 배너(Storage 공개 URL): 한 번만 받아 메모리에 둔다. 받는 중·실패·236x55가 아님 = null(앱 안 그림으로).
  _remoteBanner(url) {
    if (!url) return null;
    let st = this._banners.get(url);
    if (!st) {
      st = { img: null };
      this._banners.set(url, st);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (img.naturalWidth === EVENT_ROW.srcW && img.naturalHeight === EVENT_ROW.srcH) st.img = img;
      };
      img.src = url;
    }
    return st.img;
  }

  // 그림 하나를 basis (bx, by)에 원본의 s배로(스무딩 없이).
  _imgAt(ctx, img, bx, by, s) {
    const { offsetX, offsetY, k } = this._transform;
    drawImageSnapped(ctx, img, offsetX + bx * k, offsetY + by * k, img.width * s * k, img.height * s * k);
  }

  _eventPeriod(e, withTime) {
    const loc = getLocale();
    const key = `${e.id}|${loc}|${withTime}|${e.startsAt}|${e.endsAt}`;
    let v = this._periodCache.get(key);
    if (v == null) this._periodCache.set(key, (v = eventPeriodText(e.startsAt, e.endsAt, loc, withTime)));
    return v;
  }

  // 배너 줄 [x, y, 472, 110]: 원격 그림 -> 앱 안 그림(banner_{banner}) -> banner_default. marks = 받음 덮개·도장 / 빨간 점.
  _drawEventRow(ctx, e, x, y, marks) {
    const local = (name) => {
      const st = getUi(this._assets, `events/banner_${name}.png`);
      return uiReady(st) ? st.img : null;
    };
    const img = this._remoteBanner(e.bannerUrl) ?? (e.banner ? local(e.banner) : null) ?? local('default');
    const row = [x, y, EVENT_ROW.w, EVENT_ROW.h];
    if (img) this._imgAt(ctx, img, x, y, EVENT_ROW.w / img.width);
    else if (!this._nine(ctx, 'panels/panel_inset.png', row)) this._panel(ctx, row, COLORS.bg2, COLORS.bg3);
    this._text(ctx, localized(e.title), x + EVENT_ROW.title[0], y + EVENT_ROW.title[1], { size: 22, color: COLORS.title });
    this._text(ctx, this._eventPeriod(e, false), x + EVENT_ROW.period[0], y + EVENT_ROW.period[1], { size: 13, color: COLORS.dim });
    if (!marks) return;
    if (e.kind === 'notice') {
      const n = EVENT_ROW.notice;
      this._panel(ctx, [x + n[0], y + n[1], n[2], n[3]], COLORS.blue, COLORS.outline);
      this._text(ctx, t('menu.event.notice'), x + n[0] + n[2] / 2, y + n[1] + n[3] / 2, { size: 13, align: 'center' });
    } else if (e.claimed) {
      const r = this._toScreen(row);
      ctx.fillStyle = 'rgba(13, 10, 16, 0.55)';
      ctx.fillRect(r.x, r.y, r.width, r.height);
      const st = getUi(this._assets, 'events/stamp_claimed.png');
      if (uiReady(st)) this._imgAt(ctx, st.img, x + EVENT_ROW.stamp[0], y + EVENT_ROW.stamp[1], 2);
    } else if (canClaimEvent(e)) {
      const st = getUi(this._assets, 'menu/badge.png');
      if (uiReady(st)) this._imgAt(ctx, st.img, x + EVENT_ROW.badge[0], y + EVENT_ROW.badge[1], 3);
    }
  }

  // 목록에서 (x, y)를 탭한 줄 -> 상세 팝업.
  _openEventAt(x, y) {
    const view = this._eventView(this._popupCardBasis());
    const { offsetX, offsetY, k } = this._transform;
    const bx = (x - offsetX) / k;
    const by = (y - offsetY) / k;
    if (bx < view[0] || bx > view[0] + view[2] || by < view[1] || by > view[1] + view[3]) return;
    const step = EVENT_LIST.rowH + EVENT_LIST.rowGap;
    const off = by - view[1] + this._eventScroll;
    const i = Math.floor(off / step);
    if (i < 0 || i >= this.events.length || off - i * step > EVENT_LIST.rowH) return;
    audio.play('ui_click');
    this.openEventDetail(this.events[i]);
  }

  // 상세 팝업 열기(목록 탭, serverUi 자동 열기).
  openEventDetail(e) {
    this._eventDetailId = e.id;
    this._eventMsg = null;
    this._noticeScroll = 0;
    this.popup = 'eventDetail';
  }

  // serverUi: 받기 결과. 실패 reason은 버튼 위 빨간 한 줄(받음·기간 끝은 버튼 상태로 보인다).
  eventResult(res) {
    this._eventMsg = res.ok || ['already', 'expired', 'busy'].includes(res.reason) ? null : res.reason;
  }

  _detailEvent() {
    return this.events.find((e) => e.id === this._eventDetailId) ?? null;
  }

  _eventBtnRect([cx, cy, cw, ch]) {
    const [w, h] = EVENT_DETAIL.btn;
    return [cx + (cw - w) / 2, cy + ch - EVENT_DETAIL.btnBottom, w, h];
  }

  _eventBtnState(e) {
    return eventButtonState(e, { busy: !!this.server?.event?.busy, online: this.server?.online?.() ?? false });
  }

  // 설명 줄바꿈(줄바꿈 문자 = 새 줄). 이벤트·언어·배율이 같으면 다시 쓴다.
  _eventBodyLines(ctx, e) {
    const loc = getLocale();
    const text = localized(e.body, loc);
    const key = `${e.id}|${loc}|${this._transform.k}|${text}`;
    if (this._eventBodyWrap?.key === key) return this._eventBodyWrap.lines;
    const wrap = (para, maxW) => wrapText(para, maxW, (s) => this._measure(ctx, s, 15));
    const lines = [];
    for (const para of text.split('\n')) {
      let p = wrap(para, EVENT_DETAIL.bodyW);
      // 줄 길이를 고르게(목업처럼 "…기념해 / 모든 수호자에게…") - 줄 수가 늘면 원래대로.
      if (p.length > 1) {
        const even = wrap(para, (this._measure(ctx, para, 15) / p.length) * 1.15);
        if (even.length === p.length) p = even;
      }
      lines.push(...p);
    }
    this._eventBodyWrap = { key, lines };
    return lines;
  }

  // 보상 칸: [그림 상태, 배율, 수량] - 다이아, 골드, 아이템, 정령석 순.
  _eventRewards(b) {
    const ui = (p) => getUi(this._assets, p);
    const out = [];
    if (b?.diamonds) out.push([ui('icons/diamond.png'), 3, b.diamonds]);
    if (b?.gold) out.push([ui('icons/gold.png'), 3, formatNum(b.gold)]);
    for (const [id, n] of Object.entries(b?.items ?? {})) out.push([this.itemIcons()?.get(id), 4, n]);
    if (b?.spiritStones) out.push([ui('icons/spirit_stone.png'), 3, b.spiritStones]);
    return out;
  }

  _noticeView([cx, cy, cw, ch]) {
    const [y, bottom] = EVENT_DETAIL.noticeView;
    return [cx + (cw - EVENT_DETAIL.bodyW) / 2, cy + y, EVENT_DETAIL.bodyW, ch - y - bottom];
  }

  // 안내 본문: 넘치면 view 안에서 스크롤하고 오른쪽에 스크롤 바.
  _drawNoticeBody(ctx, card, lines, view = this._noticeView(card)) {
    const lineH = EVENT_DETAIL.bodyLineH;
    const max = Math.max(0, lines.length * lineH - view[3]);
    this._noticeScroll = Math.max(0, Math.min(this._noticeScroll, max));
    const sv = this._toScreen(view);
    ctx.save();
    ctx.beginPath();
    ctx.rect(sv.x, sv.y, sv.width, sv.height);
    ctx.clip();
    for (let i = 0; i < lines.length; i++) {
      const y = view[1] + i * lineH - this._noticeScroll;
      if (y + lineH < view[1] || y > view[1] + view[3]) continue;
      this._text(ctx, lines[i], view[0] + view[2] / 2, y + lineH / 2, { size: 15, align: 'center' });
    }
    ctx.restore();
    if (max === 0) return;
    const [gap, w] = EVENT_DETAIL.bar;
    const h = Math.max(24, (view[3] * view[3]) / (view[3] + max));
    const bar = this._toScreen([view[0] + view[2] + gap, view[1], w, view[3]]);
    const thumb = this._toScreen([view[0] + view[2] + gap, view[1] + ((view[3] - h) * this._noticeScroll) / max, w, h]);
    ctx.fillStyle = COLORS.bg3;
    ctx.fillRect(Math.round(bar.x), Math.round(bar.y), Math.round(bar.width), Math.round(bar.height));
    ctx.fillStyle = COLORS.title;
    ctx.fillRect(Math.round(thumb.x), Math.round(thumb.y), Math.round(thumb.width), Math.round(thumb.height));
  }

  _drawEventDetail(ctx, card) {
    const [cx, cy, cw] = card;
    const e = this._detailEvent();
    if (!e) return;
    const mid = cx + cw / 2;
    this._drawEventRow(ctx, e, cx + (cw - EVENT_ROW.w) / 2, cy + EVENT_DETAIL.bannerY, false);
    const lines = this._eventBodyLines(ctx, e);
    if (e.kind === 'notice') {
      this._drawNoticeBody(ctx, card, lines);
      const period = t('menu.eventDetail.period', { range: this._eventPeriod(e, true) });
      this._text(ctx, period, mid, cy + card[3] - EVENT_DETAIL.noticePeriodBottom, { size: 13, align: 'center', color: COLORS.dim });
      return;
    }
    lines.forEach((line, i) =>
      this._text(ctx, line, mid, cy + EVENT_DETAIL.bodyY + i * EVENT_DETAIL.bodyLineH, { size: 15, align: 'center' }));
    if (e.kind === 'claim') {
      this._text(ctx, t('menu.eventDetail.reward'), mid, cy + EVENT_DETAIL.rewardY, { size: 15, align: 'center', color: COLORS.title });
      const [by, bw, bh] = EVENT_DETAIL.box;
      const box = [cx + (cw - bw) / 2, cy + by, bw, bh];
      if (!this._nine(ctx, 'panels/panel_inset.png', box)) this._panel(ctx, box, COLORS.bg2, COLORS.bg3);
      const rewards = this._eventRewards(e.bundle);
      const cellW = bw / Math.max(1, rewards.length);
      rewards.forEach(([st, s, n], i) => {
        const x = box[0] + cellW * (i + 0.5);
        if (uiReady(st)) this._imgAt(ctx, st.img, Math.round(x - (st.img.width * s) / 2), Math.round(box[1] + EVENT_DETAIL.iconY - (st.img.height * s) / 2), s);
        this._text(ctx, `x${n}`, x, box[1] + EVENT_DETAIL.qtyY, { size: 15, align: 'center' });
      });
    }
    this._text(ctx, t('menu.eventDetail.period', { range: this._eventPeriod(e, true) }), mid, cy + EVENT_DETAIL.periodY, { size: 13, align: 'center', color: COLORS.dim });
    if (e.kind !== 'claim') return;
    this._text(ctx, t('menu.eventDetail.once'), mid, cy + EVENT_DETAIL.onceY, { size: 13, align: 'center', color: COLORS.dim });
    if (this._eventMsg) {
      const known = ['notFound', 'notStarted', 'platform', 'banned'].includes(this._eventMsg);
      const key = this._eventMsg === 'offline' ? 'menu.eventDetail.offline' : `menu.eventDetail.err.${known ? this._eventMsg : 'error'}`;
      this._text(ctx, t(key), mid, cy + EVENT_DETAIL.msgY, { size: 13, align: 'center', color: COLORS.redLight });
    }
    const state = this._eventBtnState(e);
    const rect = this._eventBtnRect(card);
    const down = state === 'claim' && this._pressed === 'eventClaim';
    const img = `buttons/${state === 'claim' || state === 'busy' ? 'btn_gold' : 'btn_secondary'}${down ? '_pressed' : ''}.png`;
    if (!this._nine(ctx, img, rect)) this._panel(ctx, rect, COLORS.bg2, COLORS.bg3);
    const color = state === 'claim' ? getUiMeta(this._assets, img)?.textColor ?? COLORS.bone : COLORS.dim;
    this._text(ctx, t(`menu.eventDetail.${state}`), rect[0] + rect[2] / 2, rect[1] + rect[3] / 2 + (down ? 2 : 0), { size: 18, align: 'center', color });
  }

  // 광고 칸 크기(basis) - 320x50 CSS px 배너 + 여백. 폭은 카드 안(좌우 12)으로 자른다(그러면 배너는 안 띄운다).
  _adSlotSize(cardW) {
    const k = this._transform?.k ?? 1;
    return [Math.min(EVENT_AD.bannerW / k + EVENT_AD.pad * 2, cardW - 24), EVENT_AD.bannerH / k + EVENT_AD.pad * 2];
  }

  _adSlotBasis([cx, cy, cw, ch]) {
    const [w, h] = this._adSlotSize(cw);
    return [cx + (cw - w) / 2, cy + ch - EVENT_AD.bottom - h, w, h];
  }

  // 이벤트 팝업 배너를 띄울 화면 CSS px {x, y, width, height}(칸 가운데 320x50) - 배너 좌표 계산은 여기 한 곳.
  // basis -> 캔버스 좌표(_toScreen, CSS 단위라 devicePixelRatio는 이미 빠져 있음) -> 캔버스 화면 위치(getBoundingClientRect).
  // 칸이 없거나, 배너가 칸에 안 들어가거나, 화면 밖이거나, 캔버스 폭 < minCanvasCss면 null(빈 칸만).
  adBannerCss(canvas) {
    if (this.popup !== 'event' || !this.popupAd() || !this._transform) return null;
    // box = 안전 frame 사각형(CSS px, main.js가 getBoundingClientRect를 frame으로 바꿔 둠), s = 렌더 논리 px당 CSS px.
    const box = canvas.getBoundingClientRect();
    if (box.width < EVENT_AD.minCanvasCss) return null;
    const s = box.u ?? 1;
    const r = this._toScreen(this._adSlotBasis(this._popupCardBasis()));
    const { bannerW: w, bannerH: h } = EVENT_AD;
    if (r.width * s < w || r.height * s < h) return null;
    const x = Math.round(box.left + (r.x + r.width / 2) * s - w / 2);
    const y = Math.round(box.top + (r.y + r.height / 2) * s - h / 2);
    if (x < 0 || y < 0 || x + w > window.innerWidth || y + h > window.innerHeight) return null;
    return { x, y, width: w, height: h };
  }

  // 슬라이더 한 줄의 홈/채움/손잡이 위치(basis). 터치 판정과 그리기가 같은 값을 쓴다.
  _sliderGeom(card, row) {
    const x = card[0] + SETTINGS.trackX;
    const y = card[1] + row.sliderY;
    const fillX = x + TRACK_FILL.x;
    const fillMaxW = SETTINGS.trackW - TRACK_FILL.x - TRACK_FILL.padRight;
    return { x, y, w: SETTINGS.trackW, fillX, fillMaxW, hit: { x, y: y - 22, width: SETTINGS.trackW, height: 44 } };
  }

  _drawSettingsPopup(ctx, card) {
    const [cx, cy] = card;
    for (const row of SETTINGS.rows) {
      const value = clamp01(row.channel === 'bgm' ? audio.bgmVolume : audio.sfxVolume);
      const g = this._sliderGeom(card, row);
      this._text(ctx, t(row.labelKey), cx + SETTINGS.trackX, cy + row.labelY, { size: 13 });
      this._nine(ctx, 'menu/slider_track.png', [g.x, g.y - 8, g.w, 16]);

      const fill = getUi(this._assets, 'menu/slider_fill.png');
      const fillW = g.fillMaxW * value;
      if (uiReady(fill) && fillW > 0) {
        const { offsetX, offsetY, k } = this._transform;
        drawImageSnapped(ctx, fill.img, offsetX + g.fillX * k, offsetY + (g.y - 4) * k, fillW * k, TRACK_FILL.h * k);
      }
      // 손잡이(10x14 -> 화면 20x28)는 채움 끝에 가운데 맞춤.
      const dragging = this._drag?.channel === row.channel;
      this._sprite(ctx, `menu/slider_knob${dragging ? '_pressed' : ''}.png`, g.fillX + fillW - 10, g.y - 14);
      this._text(ctx, String(Math.round(value * 100)), cx + SETTINGS.valueX, g.y, { size: 13, align: 'right' });
    }

    const { buttons, labels } = this._settingsLayout();
    for (const l of labels) this._text(ctx, t(l.key), cx + SETTINGS.trackX, cy + l.y, { size: 13, color: COLORS.dim });
    for (const btn of buttons) this._drawRowButton(ctx, card, btn);
    if (this.server?.coupon) this._drawCouponButton(ctx, card);
    if (WEB_NOTE_H) {
      const lines = t(WEB_NOTE_KEY).split('\n');
      lines.forEach((l, i) => this._text(ctx, l, cx + card[2] / 2, cy + card[3] - 24 - (lines.length - 1 - i) * 14, { size: 11, align: 'center', color: COLORS.dim }));
    }
  }

  _drawRowButton(ctx, [cx, cy], btn) {
    const [bx, by, bw, bh] = btn.rect;
    const down = this._pressed === btn.id;
    const rect = [cx + bx, cy + by, bw, bh];
    if (!this._nine(ctx, `buttons/btn_${btn.on ? 'primary' : 'secondary'}${down ? '_pressed' : ''}.png`, rect)) this._panel(ctx, rect, COLORS.bg2, btn.on ? COLORS.bone : COLORS.bg3);
    this._text(ctx, btn.label(), cx + bx + bw / 2, cy + by + bh / 2 + (down ? 2 : 0), { size: btn.size ?? 15, align: 'center' });
  }

  // 누른 버튼(소리·눌림 처리까지) | null.
  _hitButton(x, y, card, buttons) {
    for (const btn of buttons) {
      const [bx, by, bw, bh] = btn.rect;
      if (!pressButton(x, y, this._toScreen([card[0] + bx, card[1] + by, bw, bh]))) continue;
      this._pressed = btn.id;
      return btn;
    }
    return null;
  }

  _drawCouponButton(ctx, [cx, cy]) {
    const [bx, by, bw, bh] = COUPON_BTN;
    const down = this._pressed === 'coupon';
    const rect = [cx + bx, cy + by, bw, bh];
    if (!this._nine(ctx, `buttons/btn_secondary${down ? '_pressed' : ''}.png`, rect)) this._panel(ctx, rect, COLORS.bg2, COLORS.bg3);
    const dy = down ? 2 : 0;
    const label = t('menu.coupon.button');
    const x = Math.round(rect[0] + (bw - 32 - 6 - this._measure(ctx, label, 15)) / 2); // 아이콘+글자를 묶어 가운데
    this._sprite(ctx, 'menu/icon_coupon.png', x, rect[1] + 2 + dy); // 16x16 -> 화면 32
    this._text(ctx, label, x + 32 + 6, rect[1] + bh / 2 + dy, { size: 15 });
  }

  // ---- 쿠폰 팝업 ----

  _couponRect(card, r) {
    return [card[0] + r[0], card[1] + r[1], r[2], r[3]];
  }

  _drawCouponPopup(ctx, card) {
    const [cx, cy, cw] = card;
    this._text(ctx, t('menu.coupon.hint'), cx + cw / 2, cy + COUPON.hintY, { size: 13, color: COLORS.dim, align: 'center' });
    const box = this._couponRect(card, COUPON.input);
    if (!this._nine(ctx, 'menu/inset.png', box)) this._panel(ctx, box, COLORS.bg2, COLORS.bg3);
    if (this._couponMsg) this._text(ctx, couponErrorText(this._couponMsg), cx + cw / 2, cy + COUPON.msgY, { size: 13, color: COLORS.redLight, align: 'center' });
    const busy = !!this.server?.coupon?.busy;
    for (const [id, r, img, label] of [
      ['couponCancel', COUPON.cancel, 'btn_secondary', 'menu.coupon.cancel'],
      ['couponOk', COUPON.ok, 'btn_primary', busy ? 'menu.coupon.busy' : 'menu.coupon.ok'],
    ]) {
      const down = this._pressed === id;
      const rect = this._couponRect(card, r);
      if (!this._nine(ctx, `buttons/${img}${down ? '_pressed' : ''}.png`, rect)) this._panel(ctx, rect, COLORS.bg2, COLORS.bg3);
      this._text(ctx, t(label), rect[0] + r[2] / 2, rect[1] + r[3] / 2 + (down ? 2 : 0), { size: 15, align: 'center' });
    }
  }

  // 설정의 쿠폰 버튼 -> 쿠폰 팝업 + DOM 입력(탭 동작 안이라 focus로 모바일 키보드가 뜬다).
  _openCoupon() {
    this.popup = 'coupon';
    this._couponMsg = null;
    this._couponInput?.remove();
    this._couponInput = createDomInput({
      maxLength: COUPON.maxLength,
      placeholder: 'XXXX-XXXX-XXXX',
      placeholderColor: COLORS.bg3,
      ariaLabel: t('menu.coupon.title'),
      align: 'center',
      attrs: { autocapitalize: 'characters' },
      onInput: (el) => {
        // 대문자로 바꿔 보여 주되 커서 자리는 그대로.
        const up = el.value.toUpperCase();
        if (up !== el.value) {
          const [a, b] = [el.selectionStart, el.selectionEnd];
          el.value = up;
          el.setSelectionRange(a, b);
        }
        this._couponMsg = null;
      },
      onEnter: () => {
        const action = this._couponSubmit();
        if (action) this.dispatch(action);
      },
    });
  }

  // 받기: 받는 중이면 무시. 입력값은 서버로 그대로(정규화는 CouponService·서버가 한다).
  _couponSubmit() {
    if (!this.server?.coupon || this.server.coupon.busy) return null;
    this._couponMsg = null;
    return `couponRedeem:${this._couponInput?.value ?? ''}`;
  }

  // serverUi가 결과를 돌려주는 한 곳. 성공 = 입력 지우고 설정으로(획득 팝업은 serverUi), 실패 = 빨간 한 줄.
  couponResult(res) {
    if (res?.ok) {
      if (this._couponInput) this._couponInput.value = '';
      if (this.popup === 'coupon') this.popup = 'settings';
    } else if (res?.reason !== 'busy') this._couponMsg = res?.reason ?? 'error';
  }

  // 매 프레임: 쿠폰 팝업이면 입력 칸 자리에 DOM input을 겹치고, 아니면 뗀다.
  _syncCouponInput(canvas) {
    if (!this._couponInput) return;
    if (this.popup !== 'coupon') {
      this._couponInput.remove();
      this._couponInput = null;
      return;
    }
    if (!canvas?.getBoundingClientRect || !this._transform) return;
    const r = this._toScreen(this._couponRect(this._popupCardBasis(), COUPON.input));
    placeDomInput(this._couponInput, canvas, r, 1, 22 * this._transform.k);
  }

  // 계정 줄 = 서버가 켜져 있으면 늘(계정 삭제는 모든 빌드에 있어야 함). Google 연결 부분은 caps.login이 있을 때만.
  _accountOn() {
    return !!this.account;
  }

  _loginOn() {
    return (platform.caps.login?.length ?? 0) > 0;
  }

  // 설정 버튼 - 이 빌드에 있는 것만. nav = 다른 화면으로 가는 버튼(글자 뒤 ›).
  _settingsButtons() {
    return this._settingsLayout().buttons;
  }

  _settingsLayout() {
    const s = (key) => () => t(`menu.settings.${key}`);
    const nav = (id) => ({ id, label: () => `${t(`menu.settings.${id}`)} ›` });
    const game = [
      platform.caps.haptics && { id: 'haptics', label: () => t(haptics.enabled() ? 'menu.settings.hapticsOn' : 'menu.settings.hapticsOff') },
      { id: 'guardianFx', label: () => t(guardianFxSetting.enabled() ? 'menu.settings.guardianFxOn' : 'menu.settings.guardianFxOff') },
      nav('language'),
      notify.on && nav('notify'),
    ];
    const info = [nav('help'), nav('about'), this._accountOn() && nav('account'), this._rateOn() && { id: 'rate', label: s('rate') }];
    const buttons = [{ id: 'mute', rect: SETTINGS.mute, label: () => t(audio.muted ? 'menu.settings.unmute' : 'menu.settings.mute') }];
    const labels = [];
    const [x0, x1, w] = SETTINGS.col;
    let y = SETTINGS.groupsY;
    for (const [key, all] of [['menu.settings.groupGame', game], ['menu.settings.groupInfo', info]]) {
      labels.push({ key, y: y + SETTINGS.labelH / 2 - 2 });
      y += SETTINGS.labelH;
      const list = all.filter(Boolean);
      list.forEach((b, i) => {
        const wide = i % 2 === 0 && i === list.length - 1;
        buttons.push({ ...b, rect: [i % 2 ? x1 : x0, y + Math.floor(i / 2) * SETTINGS.rowH, wide ? x1 + w - x0 : w, SETTINGS.btnH] });
      });
      y += Math.ceil(list.length / 2) * SETTINGS.rowH;
    }
    return { buttons, labels, h: y + SETTINGS.bottom };
  }

  _rateOn() {
    return platform.caps.storeLinks === 'play';
  }

  // 아직 권한을 안 물어봤으면(prompt) 기본값이 켜짐이어도 알림은 안 온다 - 꺼짐으로 보이고 누르면 권한을 묻는다.
  _pushInfoOn() {
    return notify.prefs.info && notify.perm !== 'prompt';
  }

  // 이야기 다시 보기 목록 - main.js가 storyRows()로 본 줄만 { id, label } 순서대로 준다.
  _storyButtons() {
    return (this.storyRows?.() ?? []).map((row, i) => ({ id: `story:${row.id}`, rect: [LANG.x, LANG.y + i * LANG.rowH, LANG.w, LANG.h], size: 13, label: () => row.label }));
  }

  _languageButtons() {
    return LOCALE_IDS.map((id, i) => ({ id: `lang:${id}`, locale: id, on: id === getLocale(), rect: [LANG.x, LANG.y + i * LANG.rowH, LANG.w, LANG.h], label: () => localeName(id) }));
  }

  _notifyButtons() {
    const denied = notify.perm === 'denied';
    const state = (on) => t(!on ? 'notify.off' : denied ? 'notify.onBlocked' : 'notify.on');
    const out = [
      { id: 'pushInfo', rect: PUSH.info, label: () => t('notify.info', { v: state(this._pushInfoOn()) }) },
      { id: 'pushAd', rect: PUSH.ad, label: () => t('notify.ad', { v: state(notify.prefs.ad) }) },
    ];
    if (denied) out.push({ id: 'pushSettings', rect: PUSH.openBtn, size: 13, label: () => t('notify.openSettings') });
    return out;
  }

  _drawNotifyPopup(ctx, card) {
    const [cx, cy, cw] = card;
    for (const btn of this._notifyButtons()) this._drawRowButton(ctx, card, btn);
    const at = notify.prefs.ad && notify.prefs.adAt ? Date.parse(notify.prefs.adAt) : null;
    this._text(ctx, at ? t('notify.adNote', { date: dateText(at) }) : t('notify.adNoteOff'), cx + cw / 2, cy + PUSH.noteY, { size: 11, align: 'center', color: COLORS.dim });
    if (notify.perm === 'denied') this._text(ctx, t('notify.permOff'), cx + 40, cy + PUSH.warnY, { size: 11, color: COLORS.redLight });
  }

  // 알림 안내 팝업(첫 출석 뒤·첫 패스 구매 뒤). 체크박스 기본 해제(광고성은 명시적 동의) - 체크 칸은 새 그림 없이 패널 + ✓.
  _drawPushAsk(ctx, [cx, cy, cw]) {
    const body = t(notify.askKind === 'pass' ? 'menu.pushAsk.passBody' : 'menu.pushAsk.body');
    this._text(ctx, body, cx + cw / 2, cy + PUSH_ASK.bodyY, { size: 15, align: 'center' });
    const [rx, ry, , rh] = PUSH_ASK.check;
    const b = PUSH_ASK.box;
    const box = [cx + rx, cy + ry + (rh - b) / 2, b, b];
    this._panel(ctx, box, COLORS.bg2, COLORS.bone);
    if (this._pushAdCheck) this._text(ctx, '✓', box[0] + b / 2, box[1] + b / 2, { size: 20, align: 'center', color: COLORS.title });
    this._text(ctx, t('menu.pushAsk.check'), box[0] + b + 12, cy + ry + rh / 2, { size: 14 });
    PUSH_ASK.noteY.forEach((ny, i) => this._text(ctx, t(i ? 'menu.pushAsk.note2' : 'menu.pushAsk.note'), cx + cw / 2, cy + ny, { size: 11, align: 'center', color: COLORS.dim }));
    const at = (r) => [cx + r[0], cy + r[1], r[2], r[3]];
    this._drawButton(ctx, at(PUSH_ASK.later), 'pushLater', 'btn_secondary', t('menu.pushAsk.later'));
    this._drawButton(ctx, at(PUSH_ASK.ok), 'pushOk', 'btn_primary', t('menu.pushAsk.ok'));
  }

  // 2년 재확인(pushRecheck) / 설정에서 광고성 켜기 확인(pushAdConfirm) - 같은 틀.
  _drawPushTwo(ctx, [cx, cy, cw]) {
    const recheck = this.popup === 'pushRecheck';
    const lines = recheck ? [t('menu.pushRecheck.body')] : [t('menu.pushAdConfirm.body'), t('menu.pushAdConfirm.body2')];
    lines.forEach((l, i) => this._text(ctx, l, cx + cw / 2, cy + PUSH_TWO.bodyY[i], { size: 15, align: 'center' }));
    if (recheck && notify.prefs.adAt) {
      this._text(ctx, t('menu.pushRecheck.sub', { date: dateText(Date.parse(notify.prefs.adAt)) }), cx + cw / 2, cy + PUSH_TWO.subY, { size: 12, align: 'center', color: COLORS.dim });
    } else if (!recheck) {
      this._text(ctx, t('menu.pushAsk.note2'), cx + cw / 2, cy + PUSH_TWO.subY, { size: 11, align: 'center', color: COLORS.dim });
    }
    const at = (r) => [cx + r[0], cy + r[1], r[2], r[3]];
    this._drawButton(ctx, at(PUSH_TWO.cancel), 'pushCancel', 'btn_secondary', t(recheck ? 'menu.pushRecheck.off' : 'menu.pushAdConfirm.cancel'));
    this._drawButton(ctx, at(PUSH_TWO.ok), 'pushOk', 'btn_primary', t(recheck ? 'menu.pushRecheck.keep' : 'menu.pushAdConfirm.ok'));
  }

  // main.js가 메뉴 차례에 연다(notify.nextPopup).
  openPushPopup(id) {
    this._pushAdCheck = false;
    this.popup = id;
  }

  // 로케일 키 - 종료 확인은 종류(exitKind)마다 문구가 다르다.
  _popupKey() {
    if (this.popup === 'mailDetail') return 'mail'; // 제목·문장은 우편함 것
    if (this.popup !== 'exit') return this.popup;
    return { floor: 'quitFloor' }[this.exitKind] ?? 'exit';
  }

  _drawExitPopup(ctx, [cx, cy, cw]) {
    const key = this._popupKey();
    this._text(ctx, t(`menu.${key}.body`), cx + cw / 2, cy + EXIT.bodyY, { size: 15, align: 'center' });
    for (const [id, r] of [['exitCancel', EXIT.cancel], ['exitOk', EXIT.ok]]) {
      const down = this._pressed === id;
      const rect = [cx + r[0], cy + r[1], r[2], r[3]];
      if (!this._nine(ctx, `buttons/btn_secondary${down ? '_pressed' : ''}.png`, rect)) this._panel(ctx, rect, COLORS.bg2, COLORS.bg3);
      this._text(ctx, t(`menu.${key}.${id === 'exitOk' ? 'ok' : 'cancel'}`), rect[0] + r[2] / 2, rect[1] + r[3] / 2 + (down ? 2 : 0), { size: 15, align: 'center' });
    }
  }

  // ---- 저장 충돌 팝업(docs/auth.md §4-2) ----

  // L1: 같은 계정 두 기기(main.js가 시작 판정 뒤 메뉴에서 연다). L2(Google 계정 충돌)도 titles·bodyKey만 바꿔 쓴다.
  // c = { bodyKey, titles, server, device, purchases?, cancel?, onPick?(keep:'server'|'device'|'cancel') }.
  // lost(keep) = 그쪽을 고르면 사라지는 결제 수. onPick이 없으면(시작 판정) X 없이 골라야 하고, 실패하면 retry()가 later(= [나중에])로 다시 연다.
  // onPick이 있으면(L2) 고른 결과를 그쪽으로(액션 문자열 대신), X·뒤로가기·[취소] = 'cancel'.
  openSaveConflict(c) {
    this.conflict = { ...c, confirm: null, lostN: 0 };
    this.popup = 'saveConflict';
  }

  // X·뒤로가기로 돌아갈 곳.
  _backOf(popup) {
    if (popup === 'exit' && this.update?.state.level === 'force') return 'updateForce'; // 종료 취소 = 업데이트 팝업으로
    if (popup === 'exit' && this.conflict) return 'saveConflict'; // 종료 확인을 취소하면 다시 고르기
    if (popup === 'deleteAccount') return 'account';
    if (popup === 'eventDetail') return 'event';
    if (popup === 'mailDetail') return 'mail';
    if (popup === 'story') return 'help';
    if (popup === 'pushAdConfirm') return 'notify';
    return BACK_TO_SETTINGS.has(popup) ? 'settings' : null;
  }

  // 팝업이 X·뒤로가기로 닫힐 때.
  _onPopupClosed(was) {
    if (was === 'saveConflict' && this.conflict?.onPick) this._conflictDone('cancel');
    if (was === 'pushAsk') notify.answerAsk(false, false); // X·뒤로가기 = [나중에]
    if (was === 'pushRecheck') notify.answerRecheck(true); // 아무것도 안 누르면 유지
  }

  _conflictDone(keep) {
    const c = this.conflict;
    this.popup = null;
    this.conflict = null;
    this.conflictRetry = c?.retry ?? null;
    if (c?.onPick) {
      c.onPick(keep);
      return null;
    }
    return keep === 'server' ? 'cloudUseServer' : keep === 'device' ? 'cloudUseDevice' : null;
  }

  // 꼭 골라야 하는 충돌 팝업(시작 판정) - X가 없다.
  _mustPick() {
    if (this.popup === 'updateForce') return true; // 업데이트 필요 - 닫을 수 없음(뒤로가기 = 종료 확인)
    return this.popup === 'saveConflict' && !!this.conflict && !this.conflict.onPick;
  }

  _conflictConfirm(keep) {
    this.conflict.confirm = keep;
    this.conflict.lostN = this.conflict.lost?.(keep) ?? 0;
  }

  // 추천 = 최고 층이 높은 쪽, 같으면 서버 쪽. 0 = 서버, 1 = 이 기기.
  _conflictPick() {
    return this.conflict.device.bestFloor > this.conflict.server.bestFloor ? 1 : 0;
  }

  _drawButton(ctx, rect, id, img, label) {
    const down = this._pressed === id;
    if (!this._nine(ctx, `buttons/${img}${down ? '_pressed' : ''}.png`, rect)) this._panel(ctx, rect, COLORS.bg2, COLORS.bg3);
    this._text(ctx, label, rect[0] + rect[2] / 2, rect[1] + rect[3] / 2 + (down ? 2 : 0), { size: 15, align: 'center' });
  }

  _drawSaveConflictPopup(ctx, [cx, cy, cw]) {
    const c = this.conflict;
    if (!c) return;
    const at = (r) => [cx + r[0], cy + r[1], r[2], r[3]];
    if (c.confirm) {
      const [y1, y2, y3] = CONFLICT.confirmY;
      // 고르지 않은 쪽이 사라진다는 확인. L2의 server만 이 기기 결제 상품 안내(§4-2, 이 기기에 결제가 있을 때).
      const paid = c.confirm === 'server' && !!c.onPick;
      const keep = c.confirm === 'device' ? 1 : 0;
      const lines = paid
        ? t('menu.saveConflict.paidConfirm')
        : [
            t('menu.saveConflict.confirm1', { name: c.titles[1 - keep], n: fmt((keep ? c.server : c.device).bestFloor) }),
            t('menu.saveConflict.confirm2', { name: c.titles[keep] }),
            t('menu.saveConflict.confirm3'),
          ];
      if (c.lostN > 0) this._text(ctx, t('menu.saveConflict.lostPaid', { n: c.lostN }), cx + cw / 2, cy + CONFLICT.lostPaidY, { size: 13, align: 'center', color: COLORS.redLight });
      lines.forEach((l, i) => this._text(ctx, l, cx + cw / 2, cy + [y1, y2, y3][i], { size: i === 2 ? 13 : 15, align: 'center', color: i === 2 ? COLORS.redLight : COLORS.bone }));
      this._drawButton(ctx, at(CONFLICT.cancel), 'conflictCancel', 'btn_secondary', t('menu.saveConflict.cancel'));
      this._drawButton(ctx, at(CONFLICT.ok), 'conflictOk', paid ? 'btn_primary' : 'btn_danger',
        t(paid ? 'menu.saveConflict.continue' : 'menu.saveConflict.ok'));
      return;
    }
    const body = t(c.bodyKey);
    (Array.isArray(body) ? body : [body]).forEach((line, i) => this._text(ctx, line, cx + cw / 2, cy + CONFLICT.bodyY[i], { size: 14, align: 'center' }));
    const pick = this._conflictPick();
    [c.server, c.device].forEach((s, i) => {
      const r = at(CONFLICT.cards[i]);
      if (!this._nine(ctx, 'panels/panel_inset.png', r)) this._panel(ctx, r, COLORS.bg2, COLORS.bg3);
      if (i === pick) {
        // 추천 쪽 금색 테두리
        const sr = this._toScreen(r);
        const w = Math.max(2, 3 * this._transform.k);
        ctx.strokeStyle = COLORS.title;
        ctx.lineWidth = w;
        ctx.strokeRect(sr.x + w / 2, sr.y + w / 2, sr.width - w, sr.height - w);
      }
      const x = r[0] + r[2] / 2;
      const ly = CONFLICT.lineY;
      const lines = [
        [c.titles[i], 15, COLORS.title],
        [s.rebirths > 0 ? `${t('menu.saveConflict.best', { n: fmt(s.bestFloor) })} · ${t('rebirth.count', { n: s.rebirths })}` : t('menu.saveConflict.best', { n: fmt(s.bestFloor) }), 14],
        [t('menu.saveConflict.dia', { n: fmt(s.diamonds) }), 13],
        [t('menu.saveConflict.statue', { n: fmt(s.towerSum) }), 13],
        [i === 0 ? t('menu.saveConflict.savedAt', { time: shortTime(s.updatedAt) }) : t('menu.saveConflict.now'), 12, COLORS.dim],
        [i === 0 && s.platform ? `(${t(`menu.saveConflict.platform.${s.platform}`)})` : i === 1 && c.purchases > 0 ? t('menu.saveConflict.paid', { n: c.purchases }) : '', 12, COLORS.dim],
      ];
      lines.forEach(([text, size, color], j) => text && this._text(ctx, text, x, r[1] + ly[j], { size, align: 'center', color: color ?? COLORS.bone }));
      const p = CONFLICT.pick;
      this._drawButton(ctx, [r[0] + p[0], r[1] + p[1], p[2], p[3]], `conflict${i}`, i === pick ? 'btn_primary' : 'btn_secondary', t('menu.saveConflict.pick'));
    });
    this._text(ctx, t('menu.saveConflict.lost'), cx + cw / 2, cy + CONFLICT.lostY, { size: 13, align: 'center', color: COLORS.dim });
    if (c.cancel || c.later) this._drawButton(ctx, at(CONFLICT.close), 'conflictClose', 'btn_secondary', t(`menu.saveConflict.${c.later ? 'later' : 'cancel'}`));
  }

  // 'cloudUseServer' | 'cloudUseDevice'(확인 뒤) | null
  _conflictPointerDown(x, y, card) {
    const c = this.conflict;
    const at = (r) => this._toScreen([card[0] + r[0], card[1] + r[1], r[2], r[3]]);
    if (c.confirm) {
      if (pressButton(x, y, at(CONFLICT.cancel), 'cancel')) {
        this._pressed = 'conflictCancel';
        c.confirm = null;
      } else if (pressButton(x, y, at(CONFLICT.ok))) {
        this._pressed = 'conflictOk';
        return this._conflictDone(c.confirm);
      }
      return null;
    }
    if ((c.cancel || c.later) && pressButton(x, y, at(CONFLICT.close), 'cancel')) {
      this._pressed = 'conflictClose';
      return this._conflictDone('cancel');
    }
    for (let i = 0; i < 2; i++) {
      const cr = CONFLICT.cards[i];
      const p = CONFLICT.pick;
      if (!pressButton(x, y, at([cr[0] + p[0], cr[1] + p[1], p[2], p[3]]))) continue;
      this._pressed = `conflict${i}`;
      if (i === 1) {
        this._conflictConfirm('device'); // 이 기기 = 한 번 더 확인
        return null;
      }
      if (!c.onPick || c.purchases > 0) {
        this._conflictConfirm('server'); // 시작 판정 = 한 번 더 확인, L2 = 이 기기 결제 상품 안내 한 번
        return null;
      }
      return this._conflictDone('server');
    }
    return null;
  }

  // ---- 계정 팝업(docs/auth.md §5) ----

  // Google 브랜드 버튼(uiKit drawGoogleButton - 타이틀과 같은 그림).
  _drawGoogleButton(ctx, rect) {
    drawGoogleButton(ctx, this._toScreen(rect), this._transform.k, { g: this._googleG, label: t('menu.account.google'), down: this._pressed === 'accountGoogle' });
  }

  _drawAccountPopup(ctx, [cx, cy, cw]) {
    const a = this.account;
    const at = (r) => [cx + r[0], cy + r[1], r[2], r[3]];
    const mid = cx + cw / 2;
    if (a.confirm) {
      t('menu.account.signOutConfirm').forEach((l, i) => this._text(ctx, l, mid, cy + ACCOUNT.confirmY[i], { size: 14, align: 'center' }));
      this._drawButton(ctx, at(ACCOUNT.cancel), 'accountCancel', 'btn_secondary', t('menu.account.cancel'));
      this._drawButton(ctx, at(ACCOUNT.ok), 'accountOk', 'btn_danger', t('menu.account.signOut'));
    } else {
      const st = a.state();
      if (st.kind === 'linked') {
        this._text(ctx, st.email ? t('menu.account.linked', { email: st.email }) : t('menu.account.linkedNoEmail'), mid, cy + ACCOUNT.line1Y, { size: 14, align: 'center' });
        const cs = a.cloud?.();
        const line = cs?.on && cs.lastSyncAt ? t('menu.saveConflict.line', { time: shortTime(cs.lastSyncAt) }) : t('menu.saveConflict.pending');
        this._text(ctx, line, mid, cy + ACCOUNT.noteY[0], { size: 12, align: 'center', color: COLORS.dim });
        this._drawButton(ctx, at(ACCOUNT.signOut), 'accountSignOut', 'btn_secondary', t('menu.account.signOut'));
      } else if (this._loginOn()) {
        this._text(ctx, t('menu.account.guest'), mid, cy + ACCOUNT.line1Y, { size: 15, align: 'center' });
        t('menu.account.guestNote').forEach((l, i) => this._text(ctx, l, mid, cy + ACCOUNT.noteY[i], { size: 11, align: 'center', color: COLORS.dim }));
        if (a.googleOn()) this._drawGoogleButton(ctx, at(ACCOUNT.google));
      }
      if (a.msg) this._text(ctx, t(`menu.account.fail.${a.msg}`), mid, cy + ACCOUNT.msgY, { size: 13, align: 'center', color: COLORS.redLight });
      if (this.server) this._drawCodeRow(ctx, cx, cy, ACCOUNT.code, ACCOUNT.copy);
      this._text(ctx, t('menu.account.delete'), mid, cy + ACCOUNT.deleteY, { size: 12, align: 'center', color: this._pressed === 'accountDelete' ? COLORS.title : COLORS.redLight });
    }
    if (a.busy) {
      const r = this._toScreen([cx, cy, cw, POPUP_SIZES.account[1]]);
      ctx.fillStyle = COLORS.overlay;
      ctx.fillRect(r.x, r.y, r.width, r.height);
      this._text(ctx, t('menu.account.busy'), mid, cy + POPUP_SIZES.account[1] / 2, { size: 18, align: 'center', color: COLORS.title });
    }
  }

  // 'accountLink' | 'accountSignOut'(확인 뒤) | null
  _accountPointerDown(x, y, card) {
    const a = this.account;
    const hit = (r) => this._toScreen([card[0] + r[0], card[1] + r[1], r[2], r[3]]);
    if (a.confirm) {
      if (pressButton(x, y, hit(ACCOUNT.cancel), 'cancel')) {
        this._pressed = 'accountCancel';
        a.confirm = false;
      } else if (pressButton(x, y, hit(ACCOUNT.ok))) {
        this._pressed = 'accountOk';
        a.confirm = false;
        return 'accountSignOut';
      }
      return null;
    }
    const st = a.state();
    if (st.kind === 'linked' && pressButton(x, y, hit(ACCOUNT.signOut))) {
      this._pressed = 'accountSignOut';
      a.confirm = true; // §5-3 확인 한 번
      return null;
    }
    if (pressButton(x, y, hit(ACCOUNT_DEL_HIT), 'cancel')) {
      this._pressed = 'accountDelete';
      this._openDeleteAccount();
      return null;
    }
    if (st.kind !== 'linked' && this._loginOn() && a.googleOn() && pressButton(x, y, hit(ACCOUNT.google))) {
      this._pressed = 'accountGoogle';
      a.msg = null;
      return 'accountLink';
    }
    if (this.server) {
      const act = this._codeRowPointerDown(x, y, card, ACCOUNT.code, ACCOUNT.copy);
      if (act) return act;
    }
    if (!pointInRect(x, y, this._toScreen(card))) {
      this.popup = 'settings';
      audio.play('ui_cancel');
    }
    return null;
  }

  // ---- 계정 삭제(docs/auth.md §6) ----

  _deleteWord() {
    return t('menu.deleteAccount.word');
  }

  _deleteReady() {
    return (this._delInput?.value ?? '').trim().toUpperCase() === this._deleteWord().toUpperCase();
  }

  _openDeleteAccount() {
    this.popup = 'deleteAccount';
    this.account.msg = null;
    this._delInput?.remove();
    this._delInput = createDomInput({
      maxLength: DEL.maxLength,
      placeholder: this._deleteWord(),
      placeholderColor: COLORS.bg3,
      ariaLabel: t('menu.deleteAccount.title'),
      align: 'center',
      onInput: () => {
        this.account.msg = null;
      },
      onEnter: () => {
        if (this._deleteReady() && !this.account.busy) this.dispatch('accountDelete');
      },
    });
  }

  _syncDeleteInput(canvas) {
    if (!this._delInput) return;
    if (this.popup !== 'deleteAccount') {
      this._delInput.remove();
      this._delInput = null;
      return;
    }
    if (!canvas?.getBoundingClientRect || !this._transform) return;
    const r = this._toScreen(this._couponRect(this._popupCardBasis(), DEL.input));
    placeDomInput(this._delInput, canvas, r, 1, 22 * this._transform.k);
  }

  _drawDeleteAccountPopup(ctx, card) {
    const [cx, cy, cw] = card;
    const mid = cx + cw / 2;
    const a = this.account;
    t('menu.deleteAccount.body').forEach((l, i) => this._text(ctx, l, mid, cy + DEL.bodyY[i], { size: 13, align: 'center' }));
    this._text(ctx, t('menu.deleteAccount.hint', { word: this._deleteWord() }), mid, cy + DEL.hintY, { size: 13, align: 'center', color: COLORS.redLight });
    const box = this._couponRect(card, DEL.input);
    if (!this._nine(ctx, 'menu/inset.png', box)) this._panel(ctx, box, COLORS.bg2, COLORS.bg3);
    if (a.msg) this._text(ctx, t(`menu.account.fail.${a.msg}`), mid, cy + DEL.msgY, { size: 13, align: 'center', color: COLORS.redLight });
    this._drawButton(ctx, this._couponRect(card, DEL.cancel), 'delCancel', 'btn_secondary', t('menu.account.cancel'));
    const ready = this._deleteReady() && !a.busy;
    const okRect = this._couponRect(card, DEL.ok);
    if (ready) this._drawButton(ctx, okRect, 'delOk', 'btn_danger', t('menu.deleteAccount.ok'));
    else {
      this._panel(ctx, okRect, COLORS.bg2, COLORS.bg3); // 꺼진 [삭제]
      this._text(ctx, t('menu.deleteAccount.ok'), okRect[0] + okRect[2] / 2, okRect[1] + okRect[3] / 2, { size: 15, align: 'center', color: COLORS.bg3 });
    }
    if (a.busy) {
      const r = this._toScreen(card);
      ctx.fillStyle = COLORS.overlay;
      ctx.fillRect(r.x, r.y, r.width, r.height);
      this._text(ctx, t('menu.deleteAccount.busy'), mid, cy + card[3] / 2, { size: 18, align: 'center', color: COLORS.title });
    }
  }

  // 'accountDelete' | null
  _deleteAccountPointerDown(x, y, card) {
    const hit = (r) => this._toScreen(this._couponRect(card, r));
    if (pressButton(x, y, hit(DEL.cancel), 'cancel')) {
      this._pressed = 'delCancel';
      this.popup = 'account';
      return null;
    }
    if (this._deleteReady() && pressButton(x, y, hit(DEL.ok))) {
      this._pressed = 'delOk';
      return 'accountDelete';
    }
    return null;
  }

  // 업데이트 안내 3종: force(X 없음, [업데이트] + 지금 → 새 버전) / recommend([나중에][업데이트]) / ready([다시 시작]).
  _drawUpdatePopup(ctx, [cx, cy, cw]) {
    const key = this.popup;
    const body = t(`menu.${key}.body`);
    const wrapKey = `${this._transform.k}|${body}`;
    if (this._updWrap?.key !== wrapKey) this._updWrap = { key: wrapKey, lines: wrapText(body, UPD.bodyW, (str) => this._measure(ctx, str, UPD.size)) };
    this._updWrap.lines.forEach((l, i) => this._text(ctx, l, cx + cw / 2, cy + UPD.bodyY + i * UPD.lineH, { size: UPD.size, align: 'center' }));
    const at = (r) => [cx + r[0], cy + r[1], r[2], r[3]];
    if (key === 'updateForce') {
      this._drawButton(ctx, at(UPD.forceOk), 'updOk', 'btn_primary', t('menu.updateForce.ok'));
      const st = this.update?.state;
      const need = st?.latestVersion ?? (st?.minBuild != null ? `build ${st.minBuild}` : null);
      if (need) this._text(ctx, `${GAME_INFO.version} → ${need}`, cx + cw / 2, cy + UPD.verY, { size: 12, align: 'center', color: COLORS.dim });
    } else if (key === 'updateRecommend') {
      this._drawButton(ctx, at(UPD.later), 'updLater', 'btn_secondary', t('menu.updateRecommend.later'));
      this._drawButton(ctx, at(UPD.ok), 'updOk', 'btn_primary', t('menu.updateRecommend.ok'));
    } else this._drawButton(ctx, at(UPD.readyOk), 'updOk', 'btn_primary', t('menu.updateReady.ok'));
  }

  // 'updateStart'(force·recommend [업데이트]) | 'updateRestart'(ready) | null. force는 바깥 탭·X 없음.
  _updatePointerDown(x, y, card) {
    const hit = (r) => this._toScreen([card[0] + r[0], card[1] + r[1], r[2], r[3]]);
    if (this.popup === 'updateRecommend' && pressButton(x, y, hit(UPD.later), 'cancel')) {
      this._pressed = 'updLater';
      this.popup = null;
      return null;
    }
    const ok = { updateForce: UPD.forceOk, updateRecommend: UPD.ok, updateReady: UPD.readyOk }[this.popup];
    if (!pressButton(x, y, hit(ok))) return null;
    this._pressed = 'updOk';
    const act = this.popup === 'updateReady' ? 'updateRestart' : 'updateStart';
    if (this.popup !== 'updateForce') this.popup = null; // recommend: 닫고 계속 플레이(Play flexible은 받는 동안 그대로)
    return act;
  }

  _drawNudgePopup(ctx, [cx, cy, cw]) {
    const at = (r) => [cx + r[0], cy + r[1], r[2], r[3]];
    t('menu.linkNudge.body').forEach((l, i) => this._text(ctx, l, cx + cw / 2, cy + NUDGE.bodyY[i], { size: 14, align: 'center' }));
    this._drawButton(ctx, at(NUDGE.later), 'nudgeLater', 'btn_secondary', t('menu.linkNudge.later'));
    this._drawButton(ctx, at(NUDGE.ok), 'nudgeOk', 'btn_primary', t('menu.linkNudge.ok'));
  }

  // 경쟁 모드 출시 기념 안내(main.js startCompGame이 하루(KST)에 1번 연다). [확인] = 판 시작, X = 취소.
  _drawCompLaunchPopup(ctx, [cx, cy, cw]) {
    t('menu.compLaunch.body').forEach((l, i) => this._text(ctx, l, cx + cw / 2, cy + COMP_LAUNCH.bodyY[i], { size: 15, align: 'center' }));
    const when = t('menu.compLaunch.when', { when: launchWhenText(this.compLaunch) });
    this._text(ctx, when, cx + cw / 2, cy + COMP_LAUNCH.whenY, { size: 13, align: 'center', color: COLORS.title });
    const r = COMP_LAUNCH.ok;
    this._drawButton(ctx, [cx + r[0], cy + r[1], r[2], r[3]], 'compLaunchOk', 'btn_primary', t('menu.compLaunch.ok'));
  }

  // 도움말 쪽 목록 - feature가 달린 쪽(예: 'rebirth')은 helpFeatureOn(feature)이 true일 때만(그리기·이전/다음·쪽 번호 모두 이 목록 기준).
  _helpPages() {
    const pages = t('menu.help.pages');
    return Array.isArray(pages) ? pages.filter((p) => !p.feature || this.helpFeatureOn(p.feature)) : [];
  }

  _drawHelpPopup(ctx, card) {
    const [cx, cy, cw] = card;
    const pages = this._helpPages();
    if (pages.length === 0) return;
    this._helpPage = Math.min(this._helpPage, pages.length - 1);
    const page = pages[this._helpPage];
    this._text(ctx, page.title, cx + cw / 2, cy + HELP.headY, { size: 18, color: HUD_CONFIG.text.title, align: 'center' });

    let y = cy + HELP.bodyY;
    const pic = page.image ? this._helpImage(page.image) : null;
    if (pic) {
      const { offsetX, offsetY, k } = this._transform;
      const w = pic.img.width * HELP.imageScale;
      const h = pic.img.height * HELP.imageScale;
      drawImageSnapped(ctx, pic.img, offsetX + (cx + (cw - w) / 2) * k, offsetY + y * k, w * k, h * k);
      y += h + HELP.imageGap;
    }
    const strip = page.icons ? this._helpImage(page.icons) : null;
    const indent = page.icons ? HELP.iconIndent : 0;
    let para = 0;
    let first = true;
    for (const line of this._helpLines(ctx, page)) {
      if (line === null) {
        y += HELP.paraGap;
        para++;
        first = true;
        continue;
      }
      if (first && strip && (para + 1) * HELP.iconCell <= strip.img.height) {
        const { offsetX, offsetY, k } = this._transform;
        const c = HELP.iconCell;
        const d = c * HELP.iconScale;
        drawImageSnapped(ctx, strip.img, 0, para * c, c, c, offsetX + (cx + HELP.bodyX) * k, offsetY + (y - HELP.lineH / 2) * k, d * k, d * k);
      }
      first = false;
      this._text(ctx, line, cx + HELP.bodyX + indent, y, { size: HELP.textSize });
      y += HELP.lineH;
    }

    const last = pages.length - 1;
    this._helpButton(ctx, card, 'helpPrev', HELP.prev, t('menu.help.prev'), this._helpPage > 0);
    this._helpButton(ctx, card, 'helpNext', HELP.next, t('menu.help.next'), this._helpPage < last);
    this._text(ctx, `${this._helpPage + 1} / ${pages.length}`, cx + cw / 2, cy + HELP.prev[1] + HELP.prev[3] / 2, { size: 15, align: 'center' });
    this._helpButton(ctx, card, 'tutorialReplay', HELP.replay, t('tutorial.replay'), true);
    this._helpButton(ctx, card, 'storyReplay', HELP.story, t('menu.story.replay'), this._storyButtons().length > 0);
    if (page.action === 'itemPractice') this._helpButton(ctx, card, 'itemGuide', HELP.pageAction, t('menu.help.itemGuide'), true);
  }

  _drawAboutPopup(ctx, card) {
    const [cx, cy, cw] = card;
    const lines = this._aboutLines(ctx);
    const bottom = this._aboutBottom();
    const viewH = bottom - this._aboutViewY();
    let contentH = 0;
    for (const l of lines) contentH += aboutLineH(l);
    this._aboutScroll = Math.max(0, Math.min(this._aboutScroll, contentH - viewH));

    const { offsetX, offsetY, k } = this._transform;
    ctx.save();
    ctx.beginPath();
    ctx.rect(offsetX + cx * k, offsetY + (cy + this._aboutViewY()) * k, cw * k, viewH * k);
    ctx.clip();
    let y = cy + this._aboutViewY() - this._aboutScroll;
    for (const l of lines) {
      const h = aboutLineH(l);
      if (y + h > cy + this._aboutViewY() && y < cy + bottom) {
        if (l.link) {
          const b = ABOUT.link;
          this._panel(ctx, [cx + b[0], y + b[1], b[2], b[3]], COLORS.bg2, COLORS.bg3);
          this._text(ctx, l.text, cx + cw / 2, y + b[1] + b[3] / 2, { size: ABOUT.textSize, align: 'center', color: COLORS.title });
        } else if (l.head) this._text(ctx, l.head, cx + cw / 2, y + h / 2 + 4, { size: ABOUT.headSize, color: HUD_CONFIG.text.title, align: 'center' });
        else this._text(ctx, l.text, cx + ABOUT.bodyX, y + h / 2, { size: ABOUT.textSize });
      }
      y += h;
    }
    ctx.restore();
    const row = this.updateRow();
    if (row) {
      const b = ABOUT_UPD.btn;
      this._text(ctx, t('menu.updateRecommend.row', { version: row }), cx + ABOUT_UPD.textX, cy + ABOUT_UPD.textY, { size: 14, color: COLORS.title });
      this._drawButton(ctx, [cx + b[0], cy + b[1], b[2], b[3]], 'aboutUpd', 'btn_primary', t('menu.updateRecommend.ok'));
    }
    if (this.server) this._drawAboutNet(ctx, card);
  }

  // 회원 번호 칸 + [복사](게임 정보·계정 팝업 공용). c·cp = 카드 왼쪽 위 기준 rect.
  _drawCodeRow(ctx, cx, cy, c, cp) {
    const code = this.server.playerCode();
    const notice = this.aboutNotice && performance.now() < this.aboutNotice.until ? t(this.aboutNotice.key) : null;
    if (!this._nine(ctx, 'panels/panel_inset.png', [cx + c[0], cy + c[1], c[2], c[3]])) this._panel(ctx, [cx + c[0], cy + c[1], c[2], c[3]], COLORS.bg2, COLORS.bg3);
    const text = notice ?? (code ? t('net.about.code', { code }) : t('net.about.noCode'));
    this._text(ctx, text, cx + c[0] + c[2] / 2, cy + c[1] + c[3] / 2, { size: 13, align: 'center', color: notice ? COLORS.title : COLORS.bone });
    if (code) this._drawButton(ctx, [cx + cp[0], cy + cp[1], cp[2], cp[3]], 'aboutCopy', 'btn_secondary', t('net.about.copy'));
  }

  // 회원 번호 칸 누름 -> 'playerCodeDown'(길게 누르면 복사) / [복사] -> 'playerCodeCopy' / 아니면 null.
  _codeRowPointerDown(x, y, card, c, cp) {
    const at = (r) => this._toScreen([card[0] + r[0], card[1] + r[1], r[2], r[3]]);
    if (pointInRect(x, y, at(c))) return 'playerCodeDown'; // main.js: 0.5초 누르고 있으면 복사
    if (this.server.playerCode() && pressButton(x, y, at(cp))) {
      this._pressed = 'aboutCopy';
      return 'playerCodeCopy';
    }
    return null;
  }

  // 본문 스크롤 칸 위끝 - 새 버전 줄이 있으면 그 아래부터.
  _aboutViewY() {
    return ABOUT.viewY + (this.updateRow() ? ABOUT_UPD.h : 0);
  }

  _aboutBottom() {
    return this.server ? ABOUT_NET.viewBottom : ABOUT.viewBottom;
  }

  // 회원 번호(서버 id 앞 8자 - 문의 대응용, [복사] 또는 길게 누르면 전체 복사) + 내 데이터 삭제 요청.
  _drawAboutNet(ctx, [cx, cy, cw]) {
    this._drawCodeRow(ctx, cx, cy, ABOUT_NET.code, ABOUT_NET.copy);
    const cs = this.server.cloud?.();
    if (cs && (cs.on || cs.offline)) {
      const line = cs.on && cs.lastSyncAt ? t('menu.saveConflict.line', { time: shortTime(cs.lastSyncAt) }) : t('menu.saveConflict.pending');
      this._text(ctx, line, cx + cw / 2, cy + ABOUT_NET.cloudY, { size: 11, align: 'center', color: COLORS.dim });
    }
  }

  // 본문을 { head } / { text } 줄 목록으로 자른다. '{versionLine}'은 GAME_INFO로 채운다.
  _aboutLines(ctx) {
    const body = t('menu.about.body');
    const key = `${this._transform.k}|${body}`;
    if (this._aboutWrap?.key === key) return this._aboutWrap.lines;
    const lines = [];
    const versionLine = t('menu.about.version', GAME_INFO);
    for (const item of Array.isArray(body) ? body : []) {
      if (typeof item === 'object') {
        // 외부 링크가 없는 마켓(토스) - 버튼 대신 주소를 글자로.
        lines.push(item.link && !platform.caps.externalLinks ? { text: legalUrl(item.link, getLocale()) } : item);
        continue;
      }
      const wrapped = wrapText(item.replace('{versionLine}', versionLine), ABOUT.bodyW, (s) => this._measure(ctx, s, ABOUT.textSize));
      for (const text of wrapped) lines.push({ text });
    }
    this._aboutWrap = { key, lines };
    return lines;
  }

  _openAboutLinkAt(screenY) {
    let y = this._popupCardBasis()[1] + this._aboutViewY() - this._aboutScroll;
    const by = (screenY - this._transform.offsetY) / this._transform.k;
    for (const l of this._aboutWrap?.lines ?? []) {
      const h = aboutLineH(l);
      if (l.link && by >= y && by < y + h && platform.links.open(legalUrl(l.link, getLocale()))) audio.play('ui_click');
      y += h;
    }
  }

  // 게임 정보가 열려 있으면 휠로 스크롤하고 true(main.js가 기본 동작을 막는다).
  handleWheel(deltaY) {
    const key = { about: '_aboutScroll', event: '_eventScroll', eventDetail: '_noticeScroll', mailDetail: '_noticeScroll', mail: '_mailScroll', missions: '_missionScroll' }[this.popup];
    if (!key) return false;
    this[key] += deltaY * 0.5; // 범위는 그릴 때 자른다.
    return true;
  }

  _helpImage(name) {
    if (!(name in this._helpImages)) {
      this._helpImages[name] = null;
      loadImage(`assets/ui/help/${name}.png`).then((s) => {
        this._helpImages[name] = s;
      });
    }
    const state = this._helpImages[name];
    return ready(state) ? state : null;
  }

  _helpButton(ctx, [cx, cy], id, [bx, by, bw, bh], label, enabled) {
    const down = enabled && this._pressed === id;
    const rect = [cx + bx, cy + by, bw, bh];
    if (!this._nine(ctx, `buttons/btn_secondary${down ? '_pressed' : ''}.png`, rect)) this._panel(ctx, rect, COLORS.bg2, COLORS.bg3);
    this._text(ctx, label, cx + bx + bw / 2, cy + by + bh / 2 + (down ? 2 : 0), { size: 15, align: 'center', color: enabled ? COLORS.bone : COLORS.bg3 });
  }

  // 문단을 본문 폭에 맞춰 줄로 자른다(한 단어가 폭보다 길면 그 줄만 넘친다). null = 문단 사이 간격.
  _helpLines(ctx, page) {
    const key = `${this._helpPage}|${this._transform.k}|${page.title}`;
    if (this._helpWrap?.key === key) return this._helpWrap.lines;
    const lines = [];
    for (const para of page.body) {
      if (lines.length) lines.push(null);
      lines.push(...wrapText(para, HELP.bodyW - (page.icons ? HELP.iconIndent : 0), (s) => this._measure(ctx, s, HELP.textSize)));
    }
    this._helpWrap = { key, lines };
    return lines;
  }

  _drawModePopup(ctx, card) {
    const [cx, cy] = card;
    const normal = MODE.normal;
    const comp = MODE.competitive;

    const down = this._pressed === 'modeNormal';
    const nRect = [cx + normal[0], cy + normal[1], normal[2], normal[3]];
    if (!this._nine(ctx, `menu/mode_normal${down ? '_pressed' : ''}.png`, nRect)) this._panel(ctx, nRect, COLORS.purple, HUD_CONFIG.text.title);
    this._sprite(ctx, 'menu/icon_mode_normal.png', nRect[0] + 12, nRect[1] + nRect[3] / 2 - 20);
    const nFloor = this.normalFloor();
    this._text(ctx, t('menu.mode.normal'), nRect[0] + 70, nRect[1] + nRect[3] / 2 - (nFloor ? 8 : 0), { size: 22 });
    if (nFloor) this._text(ctx, t('battle.floor', { floor: nFloor }), nRect[0] + 70, nRect[1] + nRect[3] / 2 + 16, { size: 13, color: HUD_CONFIG.text.title });

    if (this.serverInBuild === false) return; // 서버 없는 빌드: 경쟁 모드 줄 없음
    // 경쟁 모드(main.js compStatus): 열렸으면 일반 모드와 같은 버튼 + 오늘 남은 입장, 아니면 잠김 모양 + 눌렀을 때 이유.
    const st = this.compStatus?.() ?? { open: false, hint: t('menu.mode.locked') };
    const cRect = [cx + comp[0], cy + comp[1], comp[2], comp[3]];
    if (st.open) {
      const cDown = this._pressed === 'modeComp';
      if (!this._nine(ctx, `menu/mode_normal${cDown ? '_pressed' : ''}.png`, cRect)) this._panel(ctx, cRect, COLORS.purple, HUD_CONFIG.text.title);
      this._sprite(ctx, 'menu/icon_mode_competitive.png', cRect[0] + 12, cRect[1] + cRect[3] / 2 - 20);
      this._text(ctx, t('menu.mode.competitive'), cRect[0] + 70, cRect[1] + cRect[3] / 2 - 8, { size: 22 });
      const left = st.left == null ? '-' : st.left;
      this._text(ctx, t('comp.entries', { left, daily: st.daily }), cRect[0] + 70, cRect[1] + cRect[3] / 2 + 16, { size: 13, color: HUD_CONFIG.text.title });
      if (this.compBadge()) this._sprite(ctx, 'menu/badge.png', cRect[0] + cRect[2] - 10, cRect[1] - 6);
    } else {
      if (!this._nine(ctx, 'menu/mode_locked.png', cRect)) this._panel(ctx, cRect, COLORS.bg2, COLORS.bg3);
      this._sprite(ctx, 'menu/icon_mode_competitive.png', cRect[0] + 12, cRect[1] + cRect[3] / 2 - 20, 0.45);
      this._text(ctx, t('menu.mode.competitive'), cRect[0] + 70, cRect[1] + cRect[3] / 2, { size: 22, color: COLORS.bg3 });
      this._sprite(ctx, 'icons/lock.png', cRect[0] + cRect[2] - 40, cRect[1] + cRect[3] / 2 - 12);
    }

    if (this._modeLockHint && !st.open) {
      this._text(ctx, st.hint ?? t('menu.mode.locked'), cx + card[2] / 2, cy + MODE.hintY, { size: 13, color: COLORS.redLight, align: 'center' });
    }
  }

  // ---- 입력 ----

  // main.js가 pointerdown마다 호출한다. 'startNormalGame'이면 game scene, 'openShop'이면 상점 scene으로 넘어간다.
  handlePointerDown(x, y) {
    if (!this._transform) return null;

    if (this.popup) return this._handlePopupPointerDown(x, y);
    if (this.chestOpenAt != null || this.crystalTapAt != null || this.altarTapAt != null) return null; // 상자 열기·원석·제단 누름 연출 중 - 다른 입력 무시

    const layout = this._layout();
    if (pressButton(x, y, this._toScreen(layout.playButton))) {
      this._pressed = 'play';
      this.popup = 'mode';
      this._modeLockHint = false;
      return null;
    }
    if (pressButton(x, y, this._toScreen(layout.shop))) {
      this._pressed = 'shop';
      return 'openShop'; // 상점은 팝업이 아니라 전체 화면 씬(src/render/shopScreen.js) - main.js가 넘어간다.
    }
    const mine = this.mine();
    if (mine && pressButton(x, y, this._toScreen(layout.mine))) {
      this._pressed = 'mine';
      if (!mine.locked) return 'openMine';
      this.showToast(t('mine.lockedToast', { floor: mine.floor }));
      return null;
    }
    // 상단 재화 바: 골드 칸 → 골드 교환, 다이아 칸 → 다이아 탭. 경계는 두 칸(BAR_ITEMS) 사이.
    const [bx, by, bw, bh] = layout.currencyBar;
    const split = BAR_ITEMS[1].iconX - 5;
    if (pressButton(x, y, this._toScreen([bx, by, split, bh]))) return 'openShopGold';
    if (pressButton(x, y, this._toScreen([bx + split, by, bw - split, bh]))) return 'openShopDia';
    if (this.missions && pressButton(x, y, this._toScreen(layout.missions))) {
      this._pressed = 'missions';
      this.popup = 'missions';
      this._msn = { tab: 'daily', chip: 'all', scroll: 0, chipScroll: 0 };
      this.missions.markSeen();
      return null;
    }
    for (const id of ['attendance', 'event', 'mail', 'settings']) {
      if (!layout[id] || !pressButton(x, y, this._toScreen(layout[id]))) continue;
      this._pressed = id;
      this.popup = id;
      this._eventScroll = 0;
      this._mailScroll = 0;
      // 서버가 켜져 있으면 main.js가 출석 상태·우편 목록을 새로 받는다.
      return this.server?.[id === 'attendance' ? 'att' : id] ? `open:${id}` : null;
    }
    // 받침대·상자·원석은 누를 때 소리·연출 없이 눌림만 - 영역 안에서 떼야 열린다(handlePointerUp). 세 영역은 안 겹친다.
    if (pointInRect(x, y, this._toScreen(this._altar().hitArea_screenPx))) this._pressed = 'altar';
    else if (pointInRect(x, y, this._toScreen(this._chest().hitArea_screenPx))) this._pressed = 'chest';
    else if (pointInRect(x, y, this._toScreen(this._crystal()))) this._pressed = 'crystal';
    return null;
  }

  // 가이드 대상(docs/guide.md 2장) -> 화면 rect(여러 조각이면 감싸는 rect). draw() 뒤에만 유효, 모르는 이름은 null.
  getGuideRect(name) {
    if (!this._transform) return null;
    const L = this._layout();
    const plate = ([x, y, w, h]) => [x - PLATE_GROW_X, y - PLATE_GROW_Y, w + PLATE_GROW_X * 2, h + PLATE_GROW_Y * 2];
    const mw = POPUP_SIZES.mode[0];
    const mh = this._modeH();
    const mode = ([x, y, w, h]) => [(BASIS_W - mw) / 2 + x, (BASIS_H - mh) / 2 + y, w, h];
    const parts = {
      currencyBar: [L.currencyBar],
      leftColumn: [L.attendance, L.event, L.mail, ...(this.missions ? [L.missions] : [])].filter(Boolean),
      rightColumn: [L.settings, L.shop, ...(this.mine() ? [L.mine] : [])], // 광산이 잠겨 있어도 버튼이 보이면 포함
      settings: [L.settings],
      altar: [this._altar().hitArea_screenPx, plate(this._altar().plate_screenPx)],
      chest: [this._chest().hitArea_screenPx, plate(this._chest().plate_screenPx)],
      crystal: [this._crystal(), plate(RANKING_PLATE)],
      playButton: [L.playButton],
      modeNormal: [mode(MODE.normal)],
      modeComp: [mode(MODE.competitive)],
      modeCard: [mode([0, -24, mw, mh + 24])], // 모드 팝업 카드 + 윗변에 걸친 문장(48x48 반)
    }[name];
    if (!parts?.length) return null;
    const x0 = Math.min(...parts.map((r) => r[0]));
    const y0 = Math.min(...parts.map((r) => r[1]));
    const x1 = Math.max(...parts.map((r) => r[0] + r[2]));
    const y1 = Math.max(...parts.map((r) => r[1] + r[3]));
    return this._toScreen([x0, y0, x1 - x0, y1 - y0]);
  }

  // 뒤로가기(main.js 핸들러 스택): 열린 팝업을 X와 같은 규칙으로 닫는다. 닫았으면 true.
  closePopup() {
    if (!this.popup) return false;
    if ((this.popup === 'account' || this.popup === 'deleteAccount') && this.account?.busy) return true; // 진행 중에는 닫지 않음
    if (this.popup === 'updateForce') return false; // 닫을 수 없음 - main.js 다음 핸들러(종료 확인)로
    if (this._mustPick()) {
      const c = this.conflict;
      if (c.confirm) c.confirm = null;
      else if (c.later) this._conflictDone('cancel');
      else return false; // 못 닫음 - main.js의 다음 핸들러(종료 확인)로
      return true;
    }
    this._onPopupClosed(this.popup);
    this.popup = this._backOf(this.popup);
    this._drag = null;
    return true;
  }

  _handlePopupPointerDown(x, y) {
    const card = this._popupCardBasis();
    if ((this.popup === 'account' || this.popup === 'deleteAccount') && this.account?.busy) return null; // "연결 중…"·"삭제 중…" - 입력 막음
    if (!this._mustPick() && pressButton(x, y, this._toScreen(this._closeRects(card).hit), 'cancel')) {
      this._pressed = 'close';
      this._onPopupClosed(this.popup);
      this.popup = this._backOf(this.popup); // 도움말·게임 정보·쿠폰·계정 X는 설정으로, 계정 삭제는 계정으로.
      return null;
    }

    if (this.popup === 'updateForce' || this.popup === 'updateRecommend' || this.popup === 'updateReady') return this._updatePointerDown(x, y, card);
    if (this.popup === 'missions') return this.missions ? missionsPointerDown(this, x, y, this._msn) : null;
    if (this.popup === 'help') {
      const hit = (r) => this._toScreen([card[0] + r[0], card[1] + r[1], r[2], r[3]]);
      const count = Math.max(1, this._helpPages().length);
      if (this._helpPage > 0 && pressButton(x, y, hit(HELP.prev))) {
        this._pressed = 'helpPrev';
        this._helpPage--;
        return null;
      }
      if (this._helpPage < count - 1 && pressButton(x, y, hit(HELP.next))) {
        this._pressed = 'helpNext';
        this._helpPage++;
        return null;
      }
      if (this._storyButtons().length > 0 && pressButton(x, y, hit(HELP.story))) {
        this._pressed = 'storyReplay';
        this.popup = 'story';
        return null;
      }
      if (pressButton(x, y, hit(HELP.replay))) {
        this.popup = null;
        return 'replayTutorial'; // main.js가 바로 튜토리얼 연습 전투로 들어간다(세이브 안 건드림).
      }
      if (this._helpPages()[this._helpPage]?.action === 'itemPractice' && pressButton(x, y, hit(HELP.pageAction))) {
        this._pressed = 'itemGuide';
        return 'replayItemPractice'; // main.js: 다음 전투 시작 때 아이템 가이드(guide.replay)
      }
    }

    // 목록은 끌기 스크롤 - 거의 안 움직이고 뗀 줄만 탭(handlePointerUp -> 상세).
    if (this.popup === 'event' && pointInRect(x, y, this._toScreen(this._eventView(card)))) {
      this._drag = { scrollFromY: y, scrollStart: this._eventScroll, key: '_eventScroll' };
      return null;
    }

    if (this.popup === 'eventDetail') {
      const e = this._detailEvent();
      if (e?.kind === 'notice') {
        // 본문 + 스크롤 바 자리까지 끌기.
        const [vx, vy, vw, vh] = this._noticeView(card);
        if (pointInRect(x, y, this._toScreen([vx, vy, vw + EVENT_DETAIL.bar[0] + EVENT_DETAIL.bar[1], vh]))) {
          this._drag = { scrollFromY: y, scrollStart: this._noticeScroll, key: '_noticeScroll' };
          return null;
        }
      }
      // 'none' = 누름 소리 없음(받기 결과 소리는 획득 팝업). 받는 중·받음·끝남·오프라인은 못 누름.
      if (e && this._eventBtnState(e) === 'claim' && pressButton(x, y, this._toScreen(this._eventBtnRect(card)), 'none')) {
        this._pressed = 'eventClaim';
        this._eventMsg = null;
        return `eventClaim:${e.id}`;
      }
    }

    if (this.popup === 'about') {
      const row = this.updateRow();
      if (row && pressButton(x, y, this._toScreen([card[0] + ABOUT_UPD.btn[0], card[1] + ABOUT_UPD.btn[1], ABOUT_UPD.btn[2], ABOUT_UPD.btn[3]]))) {
        this._pressed = 'aboutUpd';
        return 'updateStart';
      }
      const view = [card[0], card[1] + this._aboutViewY(), card[2], this._aboutBottom() - this._aboutViewY()];
      if (pointInRect(x, y, this._toScreen(view))) {
        this._drag = { scrollFromY: y, scrollStart: this._aboutScroll, key: '_aboutScroll' };
        return null;
      }
      if (this.server) {
        const act = this._codeRowPointerDown(x, y, card, ABOUT_NET.code, ABOUT_NET.copy);
        if (act) return act;
      }
    }

    if (this.popup === 'coupon') {
      const hit = (r) => this._toScreen(this._couponRect(card, r));
      if (pressButton(x, y, hit(COUPON.cancel), 'cancel')) {
        this._pressed = 'couponCancel';
        this.popup = 'settings';
        return null;
      }
      if (pressButton(x, y, hit(COUPON.ok), 'none')) {
        const action = this._couponSubmit();
        if (action) {
          this._pressed = 'couponOk';
          audio.play('ui_click');
        }
        return action;
      }
    }

    if (this.popup === 'notify') {
      const btn = this._hitButton(x, y, card, this._notifyButtons());
      if (btn?.id === 'pushInfo') {
        const on = !this._pushInfoOn();
        notify.setInfo(on);
        if (on) notify.ensurePermission();
      }
      if (btn?.id === 'pushAd') {
        if (notify.prefs.ad) notify.setAd(false);
        else this.popup = 'pushAdConfirm'; // 켤 때는 동의 문구를 한 번 보여 주고 확인
      }
      if (btn?.id === 'pushSettings') platform.notifications.openSettings();
      return null;
    }

    if (this.popup === 'story') {
      const btn = this._hitButton(x, y, card, this._storyButtons());
      if (btn) this.popup = null;
      return btn ? btn.id : null; // 'story:{줄 id}' - main.js가 그 줄을 틀고, 끝나면 이 목록으로 돌아온다
    }

    if (this.popup === 'language') {
      const btn = this._hitButton(x, y, card, this._languageButtons());
      if (btn) {
        setLocale(btn.locale);
        storage.save('locale', btn.locale);
      }
      return null;
    }

    if (this.popup === 'settings') {
      if (this.server?.coupon && pressButton(x, y, this._toScreen(this._couponRect(card, COUPON_BTN)))) {
        this._pressed = 'coupon';
        this._openCoupon();
        return null;
      }
      for (const row of SETTINGS.rows) {
        const g = this._sliderGeom(card, row);
        if (!pointInRect(x, y, this._toScreen([g.hit.x, g.hit.y, g.hit.width, g.hit.height]))) continue;
        this._drag = { channel: row.channel, geom: g };
        this._applySliderAt(x, g);
        audio.play('gem_select');
        return null;
      }
      const btn = this._hitButton(x, y, card, this._settingsButtons());
      switch (btn?.id) {
        case 'mute':
          audio.toggleMute();
          break;
        case 'haptics':
          haptics.setEnabled(!haptics.enabled());
          break;
        case 'guardianFx':
          guardianFxSetting.setEnabled(!guardianFxSetting.enabled());
          break;
        case 'rate':
          platform.links.openStore(); // 인앱 리뷰 API는 버튼에서 부르지 않는다(창이 안 뜰 수 있음)
          break;
        case 'language':
          this.popup = 'language';
          break;
        case 'notify':
          this.popup = 'notify';
          break;
        case 'about':
          this.popup = 'about';
          this._aboutScroll = 0;
          break;
        case 'help':
          this.popup = 'help';
          this._helpPage = 0;
          break;
        case 'account':
          this.popup = 'account';
          this.account.msg = null;
          this.account.confirm = false;
          break;
      }
      if (btn) return null;
    }

    if (this.popup === 'exit') {
      const hit = (r) => this._toScreen([card[0] + r[0], card[1] + r[1], r[2], r[3]]);
      if (pressButton(x, y, hit(EXIT.cancel), 'cancel')) {
        this._pressed = 'exitCancel';
        this.popup = this._backOf('exit');
      } else if (pressButton(x, y, hit(EXIT.ok))) {
        this._pressed = 'exitOk';
        this.popup = this._backOf('exit');
        // main.js: 마을로 / me-delete / platform.lifecycle.exit()
        return { floor: 'quitFloor' }[this.exitKind] ?? 'exitApp';
      }
      return null;
    }

    if (this.popup === 'account' && this.account) return this._accountPointerDown(x, y, card);
    if (this.popup === 'deleteAccount' && this.account) return this._deleteAccountPointerDown(x, y, card);
    if (this.popup === 'compLaunch') {
      const r = COMP_LAUNCH.ok;
      if (pressButton(x, y, this._toScreen([card[0] + r[0], card[1] + r[1], r[2], r[3]]))) {
        this._pressed = 'compLaunchOk';
        this.popup = null;
        return 'compLaunchOk';
      }
    }
    if (this.popup === 'pushAsk') {
      const hit = (r) => this._toScreen([card[0] + r[0], card[1] + r[1], r[2], r[3]]);
      if (pressButton(x, y, hit(PUSH_ASK.check))) this._pushAdCheck = !this._pushAdCheck;
      else if (pressButton(x, y, hit(PUSH_ASK.later), 'cancel')) {
        this._pressed = 'pushLater';
        this.popup = null;
        notify.answerAsk(false, false);
      } else if (pressButton(x, y, hit(PUSH_ASK.ok))) {
        this._pressed = 'pushOk';
        this.popup = null;
        notify.answerAsk(true, !!this._pushAdCheck);
      }
      return null;
    }
    if (this.popup === 'pushRecheck' || this.popup === 'pushAdConfirm') {
      const hit = (r) => this._toScreen([card[0] + r[0], card[1] + r[1], r[2], r[3]]);
      const recheck = this.popup === 'pushRecheck';
      if (pressButton(x, y, hit(PUSH_TWO.cancel), 'cancel')) {
        this._pressed = 'pushCancel';
        this.popup = recheck ? null : 'notify';
        if (recheck) notify.answerRecheck(false);
      } else if (pressButton(x, y, hit(PUSH_TWO.ok))) {
        this._pressed = 'pushOk';
        this.popup = recheck ? null : 'notify';
        if (recheck) notify.answerRecheck(true);
        else {
          notify.setAd(true);
          notify.ensurePermission();
        }
      }
      return null;
    }
    if (this.popup === 'linkNudge') {
      const hit = (r) => this._toScreen([card[0] + r[0], card[1] + r[1], r[2], r[3]]);
      if (pressButton(x, y, hit(NUDGE.later), 'cancel')) {
        this._pressed = 'nudgeLater';
        this.popup = null;
      } else if (pressButton(x, y, hit(NUDGE.ok))) {
        this._pressed = 'nudgeOk';
        this.popup = 'account';
        this.account.msg = null;
        this.account.confirm = false;
        return 'accountLink';
      }
      return null;
    }
    // 저장 충돌: 둘 중 하나는 골라야 한다(X 없음, 뒤로가기 = 종료 확인). 고른 게 실패했을 때만 [나중에] = 다음 실행 때 다시 물음. 바깥 탭은 무시.
    if (this.popup === 'saveConflict') return this.conflict ? this._conflictPointerDown(x, y, card) : null;

    if (this.popup === 'attendance' && this.server?.att) {
      const r = [card[0] + ATT.claim[0], card[1] + ATT.claim[1], ATT.claim[2], ATT.claim[3]];
      const s = this.server.att.status;
      if (s?.ok && !s.claimedToday && !this.server.att.busy && pressButton(x, y, this._toScreen(r), 'none')) {
        this._pressed = 'attClaim';
        return 'attClaim';
      }
      if (s?.ok && s.claimedToday && pressButton(x, y, this._toScreen(r))) {
        this.popup = null; // "내일 또 와요" = 닫기
        return null;
      }
      // 그 밖은 아래 공통 처리로 - 카드 바깥 탭 = 닫기.
    }

    if (this.popup === 'mail' && this.server?.mail) {
      if (this.server.mail.busy) return null;
      if (pointInRect(x, y, this._toScreen(this._mailView(card)))) {
        for (const { m, btn } of this._mailRows(card)) {
          if (!pressButton(x, y, this._toScreen(btn), 'none')) continue;
          if (!m.claimed && isNoticeMail(m)) {
            audio.play('ui_click');
            this._openMailDetail(m); // 안 읽은 공지 = 전체 글을 열고 거기서 읽음 처리
            return null;
          }
          this._pressed = `mail:${m.id}`;
          return `${m.claimed ? 'mailDelete' : 'mailClaim'}:${m.id}`;
        }
        this._drag = { scrollFromY: y, scrollStart: this._mailScroll, key: '_mailScroll' }; // 버튼 밖 = 목록 끌기
        return null;
      }
      // 그 밖은 아래 공통 처리로 - 카드 바깥 탭 = 닫기.
    }

    if (this.popup === 'mailDetail' && this.server?.mail) {
      const [vx, vy, vw, vh] = this._mailDetailView(card);
      if (pointInRect(x, y, this._toScreen([vx, vy, vw + EVENT_DETAIL.bar[0] + EVENT_DETAIL.bar[1], vh]))) {
        this._drag = { scrollFromY: y, scrollStart: this._noticeScroll, key: '_noticeScroll' };
        return null;
      }
      const m = this._detailMail();
      if (m && !this.server.mail.busy && pressButton(x, y, this._toScreen(this._eventBtnRect(card)))) {
        this.popup = 'mail';
        return m.claimed ? null : `mailClaim:${m.id}`; // 이미 읽은 공지는 닫기만
      }
    }

    if (this.popup === 'mode') {
      const nRect = [card[0] + MODE.normal[0], card[1] + MODE.normal[1], MODE.normal[2], MODE.normal[3]];
      // 전환음(ui_game_enter)은 main.js가 전환 시작과 함께 낸다.
      if (pressButton(x, y, this._toScreen(nRect), 'none')) {
        this._pressed = 'modeNormal';
        this.popup = null;
        return 'startNormalGame';
      }
      const cRect = [card[0] + MODE.competitive[0], card[1] + MODE.competitive[1], MODE.competitive[2], MODE.competitive[3]];
      if (this.serverInBuild === false) cRect[3] = 0; // 경쟁 모드 줄 없음 - 그 자리는 카드 안 빈칸
      if (this.compStatus?.().open && pressButton(x, y, this._toScreen(cRect), 'none')) {
        this._pressed = 'modeComp';
        this.popup = null;
        return 'startCompGame'; // main.js가 서버에 판 시작을 묻고 들어간다
      }
      if (pressButton(x, y, this._toScreen(cRect))) {
        this._modeLockHint = true;
        return null;
      }
    }

    if (!pointInRect(x, y, this._toScreen(card))) {
      this.popup = null; // 카드 바깥(오버레이) 탭 = 닫기.
      audio.play('ui_cancel');
    }
    return null;
  }

  _applySliderAt(x, geom) {
    const { offsetX, k } = this._transform;
    const fillX = offsetX + geom.fillX * k;
    audio.setVolume(this._drag.channel, clamp01((x - fillX) / (geom.fillMaxW * k)));
  }

  handlePointerMove(x, y) {
    if (!this._drag || !this._transform) return;
    if (this._drag.scrollFromY != null) this[this._drag.key] = this._drag.scrollStart - (y - this._drag.scrollFromY) / this._transform.k;
    else if (this._drag.scrollFromX != null) this[this._drag.key] = this._drag.scrollStart - (x - this._drag.scrollFromX) / this._transform.k; // 임무 업적 칩 줄
    else this._applySliderAt(x, this._drag.geom);
  }

  // (x, y)가 없으면(pointercancel) 누름만 푼다. 영역 안에서 떼면 받침대 'openPrep'(문양 탭 연출 - main.js가 altarTapDone() 때 정비 팝업), 원석 'openRanking'(랭킹 팝업),
  // 상자 'openVault'(열기 연출을 시작한다 - main.js가 chestOpenMs() 뒤에 보관함 팝업을 연다). 원석도 누름 연출 crystalTapMs() 뒤에 연다.
  handlePointerUp(x, y) {
    const up = this._transform && x != null;
    const on = (id, r) => up && this._pressed === id && pointInRect(x, y, this._toScreen(r));
    const altar = on('altar', this._altar().hitArea_screenPx);
    const chest = on('chest', this._chest().hitArea_screenPx);
    const crystal = on('crystal', this._crystal());
    // 게임 정보 본문을 끌지 않고 뗐으면(탭) 그 자리의 링크 버튼을 연다.
    const d = this._drag;
    if (up && this.popup === 'about' && d?.key === '_aboutScroll' && isTap(d.scrollFromY, y, this._transform.k)) this._openAboutLinkAt(y);
    if (up && this.popup === 'event' && d?.key === '_eventScroll' && isTap(d.scrollFromY, y, this._transform.k)) this._openEventAt(x, y);
    if (up && this.popup === 'mail' && d?.key === '_mailScroll' && isTap(d.scrollFromY, y, this._transform.k)) this._openMailAt(x, y);
    // 업적 칩 줄을 끌지 않고 뗐으면(탭) 누른 칩으로.
    if (up && this.popup === 'missions' && d?.chip && d.chip !== this._msn.chip && isTap(d.scrollFromX, x, this._transform.k)) Object.assign(this._msn, { chip: d.chip, scroll: 0 });
    this._pressed = null;
    this._drag = null;
    if (!altar && !chest && !crystal) return null;
    audio.play('ui_click');
    if (crystal && this.serverInBuild === false) {
      this.showToast(t('menu.rankingAppOnly')); // 서버 없는 빌드: 원석은 장식, 랭킹 대신 안내
      return null;
    }
    if (chest) this.chestOpenAt = performance.now();
    if (crystal) this.crystalTapAt = performance.now();
    if (altar) this.altarTapAt = performance.now();
    return altar ? 'openPrep' : chest ? 'openVault' : 'openRanking';
  }
}

// 쿠폰 실패 reason -> 문구(모르는 reason은 err.error).
export function couponErrorText(reason) {
  return t(`menu.coupon.err.${COUPON_REASONS.includes(reason) ? reason : 'error'}`);
}
