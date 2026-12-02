// 닉네임 금칙어. 이름(소문자·NFKC)과 그 변형(숫자를 글자로 읽기 4->a, 숫자 빼기 "씨1발")에 이 글자가 들어 있으면 거절.
export const BADWORDS = [
  "운영자", "관리자", "admin", "official", "gemguardians",
  // 한국어
  "시발", "씨발", "씨빨", "시이발", "씨이발", "씹", "좆", "존나", "지랄", "개새", "새끼", "병신", "븅신",
  "멍청이", "등신", "찐따", "쓰레기", "애미", "애비뒤", "느금", "섹스", "보지", "자지", "야동", "딸딸이", "강간",
  "한남충", "한녀충", "틀딱", "맘충", "급식충", "자살", "살인", "살해", "목매달", "사기꾼", "핵쟁이", "해킹", "매크로", "미친",
  "엿먹",
  // 영어
  "fuck", "fck", "shit", "bitch", "bastard", "asshole", "damn", "idiot", "stupid", "moron", "dumbass",
  "sex", "porn", "hentai", "blowjob", "pussy", "dick", "cunt", "sonofabitch",
  "nigger", "nigga", "faggot", "retard", "suicide", "murder", "cocaine",
  // 일본어
  "運営", "管理者", "公式", "くそ", "クソ", "くたばれ", "ちくしょう", "ばか", "バカ", "あほ", "アホ", "まぬけ",
  "きもい", "うざい", "死ね", "セックス", "エロ", "まんこ", "マンコ", "ちんこ", "チンコ", "ちんぽ", "チンポ",
  "キチガイ", "ガイジ", "殺す", "殺人", "自殺", "強姦",
];
// 정상 이름 안에 흔히 들어 있는 짧은 말 - 이름 전체(숫자 뺀 것)가 이것일 때만 거절(skill, closer, grape, method, シネマ, くずは).
export const EXACT_BADWORDS = ["kill", "loser", "rape", "meth", "weed", "heroin", "しね", "シネ", "くず", "クズ"];

const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b" };
export const hasBadword = (s: string) => {
  const low = s.normalize("NFKC").toLowerCase();
  const forms = [low, low.replace(/[0-9]/g, (d) => LEET[d] ?? d), low.replace(/[0-9]/g, "")];
  return forms.some((f) => BADWORDS.some((w) => f.includes(w)) || EXACT_BADWORDS.includes(f));
};
