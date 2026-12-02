// 보상 키별 기기 grant() 도입 빌드(versionCode) - docs/app-update.md §4-3. 값은 git 기록(src/game/inventory.js _applyBundle).
// 관리자 지급·이벤트 등록 때 번들에서 min_build를 자동으로 채우고, 출석 보상에서 그 빌드가 못 받는 키를 뺀다.

// appBuild를 보내지 않는 앱(1.0.5 = build 16 이하)은 hello가 0으로 저장한다. 16 이하에 들어온 키로 min_build를 걸면
// 이미 받을 수 있는 그 앱들까지 막히므로, 자동 min_build는 이 빌드보다 뒤에 들어온 키만.
export const LEGACY_BUILD = 16;

// null = 아직 받을 수 있는 앱이 없음(지급 화면이 경고).
export const KEY_INTRO: Record<string, number | null> = {
  gold: 0, diamonds: 0, items: 0, skills: 0, flags: 0,
  spirits: 8, spiritStones: 8, // b3ae4ab 2026-11-24 정령 시스템(0.1.0, build 8) - 공개 출시(build 11) 전
  levels: null, // 관리자 레벨 지급(docs/admin.md §4-3) - 기기 grant()가 아직 모름
};

// 번들을 받으려면 필요한 빌드(자동 min_build, 없으면 null)와 아직 아무 앱도 모르는 키 목록.
export function minBuildFor(bundle: unknown): { minBuild: number | null; unsupported: string[] } {
  let minBuild: number | null = null;
  const unsupported: string[] = [];
  if (!bundle || typeof bundle !== "object" || Array.isArray(bundle)) return { minBuild, unsupported };
  for (const k of Object.keys(bundle)) {
    const b = Object.hasOwn(KEY_INTRO, k) ? KEY_INTRO[k] : null;
    if (b === null) unsupported.push(k);
    else if (b > LEGACY_BUILD) minBuild = Math.max(minBuild ?? 0, b);
  }
  return { minBuild, unsupported };
}

// 이 빌드가 못 받는 키를 뺀 번들(출석 보상처럼 min_build로 미룰 수 없는 것). 다 빠지면 {}.
export function stripForBuild<T extends Record<string, unknown>>(bundle: T, build: number): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(bundle)) {
    const b = Object.hasOwn(KEY_INTRO, k) ? KEY_INTRO[k] : null;
    if (b !== null && (b <= LEGACY_BUILD || build >= b)) out[k] = v;
  }
  return out as Partial<T>;
}
