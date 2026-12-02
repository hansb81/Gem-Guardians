// 시작 정보(docs/auth.md §1-E 1번): att-status·mail-list·claims-pending·event-list 본문 + save 메타.
// 각 함수와 hello가 같은 코드를 쓴다 - hello 한 번으로 시작 호출을 4~5번에서 1번으로.
import { must } from "./result.ts";
import { kstDate } from "./kst.ts";
import { ATTENDANCE_DAYS, ATTENDANCE_STREAK } from "./attendance.ts";
import { visibleMail } from "./mail.ts";
import { saveMeta } from "./save.ts";
import { stripForBuild } from "./app_keys.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

// build = 요청을 보낸 기기 빌드(appBuildOf(body.appBuild), 없음 = 0 = 옛 앱) - docs/app-update.md §4-3·§12.
// min_build가 이보다 높은 우편·이벤트·지급은 빼고, 출석 보상표에서는 못 받는 키를 뺀다.

// 출석 보상표 - 이 빌드가 못 받는 키는 뺀다(출석은 min_build로 미룰 수 없다. att-claim도 같은 표).
export const attBundles = (build: number) => ({
  days: ATTENDANCE_DAYS.map((b) => stripForBuild(b, build)),
  streak: { ...ATTENDANCE_STREAK, bonus: stripForBuild(ATTENDANCE_STREAK.bonus, build) },
});

// 이번 판 진행·오늘 받았는지·보상표 + 연속 출석(표시용: 어제·오늘 받은 게 아니면 끊긴 것 = 0).
export async function attStatus(db: Db, uid: string, build: number) {
  const t = attBundles(build);
  const today = kstDate();
  const a = must(await db.from("attendance").select("days, last_date, streak").eq("player_id", uid).maybeSingle()) as
    | { days: number; last_date: string | null; streak?: number }
    | null;
  const claimedToday = a?.last_date === today;
  const days = a && !(a.days >= 7 && !claimedToday) ? a.days : 0; // 7칸 다 받고 날이 바뀌면 새 판
  const alive = claimedToday || a?.last_date === kstDate(Date.now() - 86400e3);
  const saved = a?.streak ?? 0;
  return {
    ok: true, today, days, claimedToday, rewards: t.days,
    streak: alive ? saved : 0,
    streakBroken: !!a?.last_date && !alive && saved > 0, // 그저께 이전에 끊김 - 오늘 받으면 1일부터
    streakGoal: t.streak.goal,
    streakBonus: t.streak.bonus,
  };
}

// 우편 목록(최근 50, 받은 것도 claimed로 표시).
export async function mailList(db: Db, uid: string, build: number) {
  return {
    ok: true,
    mail: (await visibleMail(db, uid, build)).map((m) => ({
      id: m.id, title: { ko: m.title_ko, en: m.title_en }, bundle: m.bundle,
      expiresAt: m.expires_at ? Date.parse(m.expires_at) : null, claimed: m.claimed,
    })),
  };
}

// 서버에 기록됐지만 기기가 아직 지급 확인 안 한 것들(앱이 중간에 죽은 경우 복구).
// min_build가 이 빌드보다 높은 것은 업데이트 뒤에(지급 기록은 그대로).
export async function claimsPending(db: Db, uid: string, build: number) {
  const list = must(await db.from("claims").select("tx_id, kind, bundle").eq("player_id", uid).is("granted_at", null)
    .or(`min_build.is.null,min_build.lte.${build}`).limit(100)) as
    | { tx_id: string; kind: string; bundle: unknown }[]
    | null;
  return { ok: true, claims: (list ?? []).map((c) => ({ txId: c.tx_id, kind: c.kind, bundle: c.bundle })) };
}

// 지금 보이는 이벤트 목록(docs/events.md) - SQL event_list.
export async function eventList(db: Db, uid: string, build: number) {
  return { ok: true, events: (must(await db.rpc("event_list", { p_player: uid, p_build: build })) as unknown[] | null) ?? [] };
}

// hello에 붙이는 묶음. events는 옛 앱이 모르는 키라 무시한다.
export async function startInfo(db: Db, uid: string, build: number) {
  const [att, mail, claims, save, events] = await Promise.all([
    attStatus(db, uid, build), mailList(db, uid, build), claimsPending(db, uid, build), saveMeta(db, uid), eventList(db, uid, build),
  ]);
  return { att, mail, claims, save, events };
}
