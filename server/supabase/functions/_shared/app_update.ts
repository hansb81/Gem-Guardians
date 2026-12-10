// 최소 버전 체크(docs/app-update.md §2, §4-2). hello가 쓰고 테스트가 바로 부른다(auth.ts를 안 불러서 import 가능).
// deno-lint-ignore no-explicit-any
type Db = any;
// 표 값이 없을 때(읽기 실패·모르는 플랫폼)는 숫자 칸이 null - 앱은 minBuild가 숫자일 때만 저장값을 덮는다(§9).
export type Update = { level: "none" | "recommend" | "force"; minBuild: number | null; latestBuild: number | null; latestVersion: string | null };

export const MAX_BUILD = 1_000_000;
// body.appBuild: 0~1e6 정수만, 아니면(없음 = 1.0.5 이하 포함) 0.
export const appBuildOf = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= MAX_BUILD ? v as number : 0);

// 내 빌드 < 최소 = force, < 최신 = recommend, 아니면 none.
export const updateLevel = (build: number, min: number, latest: number): Update["level"] =>
  build < min ? "force" : build < latest ? "recommend" : "none";

const NONE: Update = { level: "none", minBuild: null, latestBuild: null, latestVersion: null };

// app_versions 한 줄 -> 판정. 표를 못 읽거나 줄이 없으면 none(버전 체크 때문에 게임이 막히면 안 됨).
export async function updateOf(db: Db, platform: unknown, build: number): Promise<Update> {
  if (typeof platform !== "string") return NONE;
  try {
    const { data, error } = await db.from("app_versions").select("min_build, latest_build, latest_version")
      .eq("platform", platform).maybeSingle();
    if (error || !data) return NONE;
    const r = data as { min_build: number; latest_build: number; latest_version: string | null };
    return { level: updateLevel(build, r.min_build, r.latest_build), minBuild: r.min_build, latestBuild: r.latest_build,
      latestVersion: r.latest_version };
  } catch {
    return NONE;
  }
}

// 환생 원격 끄기(docs/rebirth.md 11-3) - app_versions.rebirth_off. 못 읽으면(열 없음·오류·줄 없음) undefined = 앱이 마지막 값을 쓴다.
// updateOf와 따로 읽는다 - 마이그레이션 전에 함수가 먼저 배포돼도 minBuild 판정은 깨지지 않게.
export async function rebirthOffOf(db: Db, platform: unknown): Promise<boolean | undefined> {
  if (typeof platform !== "string") return undefined;
  try {
    const { data, error } = await db.from("app_versions").select("rebirth_off").eq("platform", platform).maybeSingle();
    return error || typeof data?.rebirth_off !== "boolean" ? undefined : data.rebirth_off;
  } catch {
    return undefined;
  }
}
