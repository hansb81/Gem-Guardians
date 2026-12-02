import { ko } from './locales/ko.js';
import { en } from './locales/en.js';
import { ja } from './locales/ja.js';

// 로케일 사전 등록부 - 언어를 추가할 때는 locales/에 같은 키 구조의 파일을 만들고
// 여기에만 등록하면 된다(호출부 수정 불필요).
const LOCALES = { ko, en, ja };
const DEFAULT_LOCALE = 'ko';

let currentLocale = DEFAULT_LOCALE;

export function setLocale(locale) {
  if (LOCALES[locale]) currentLocale = locale;
}

export function getLocale() {
  return currentLocale;
}

// 숨긴 언어: 사전은 그대로 두고(테스트·번역 유지) 언어 목록·기기 언어·저장된 선택에서만 뺀다.
// ja = 보류(일본 법 검토, docs/ja-review.md) - 다시 열려면 여기서 지운다.
const HIDDEN = new Set(['ja']);

// 설정 > 언어 팝업이 이 순서대로 보여 준다.
export const LOCALE_IDS = Object.keys(LOCALES).filter((id) => !HIDDEN.has(id));
// 그 언어로 쓴 이름('한국어', 'English', …) - 지금 언어와 상관없이 같다.
// 첫 실행(설정에서 고른 적 없음): 기기 선호 언어 중 우리가 가진 첫 언어, 하나도 없으면 영어. langs = navigator.languages.
export function deviceLocale(langs) {
  for (const l of langs ?? []) {
    const id = String(l).toLowerCase().split('-')[0];
    if (LOCALES[id] && !HIDDEN.has(id)) return id;
  }
  return 'en';
}
export const localeName = (id) => LOCALES[id].menu.language.name;

// 서버가 주는 { ko, en, … } 글(이벤트·우편·쿠폰 제목). 지금 언어가 없으면 영어, 그것도 없으면 한국어.
export function localized(text, locale = currentLocale) {
  return text?.[locale] || text?.en || text?.ko || '';
}

// 데이터(JSON)에서 온 이름용 - 사전에 번역이 없으면 데이터 원문(fallback)을 그대로 쓴다.
export function tOr(key, fallback) {
  const dict = LOCALES[currentLocale] ?? LOCALES[DEFAULT_LOCALE];
  return key.split('.').reduce((obj, part) => obj?.[part], dict) ?? fallback;
}

// key: 'popup.pause.title' 같은 점 표기 경로. params에 담긴 값으로 '{name}' 플레이스홀더를 치환한다.
// 키가 없으면(번역 누락) 키 문자열 자체를 돌려줘 화면에서 바로 눈에 띄게 한다.
export function t(key, params) {
  const dict = LOCALES[currentLocale] ?? LOCALES[DEFAULT_LOCALE];
  const value = key.split('.').reduce((obj, part) => obj?.[part], dict) ?? key;
  if (!params) return value;
  return value.replace(/\{(\w+)\}/g, (_, name) => params[name] ?? '');
}
