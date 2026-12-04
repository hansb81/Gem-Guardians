// 임무 상자·업적 받기(docs/missions.md 6-2) - SQL mission_claim, claims_prune, metrics(missions·dChest). PGlite 방식(metrics_test 참고).
// 실행: deno test -A --no-check server/supabase/tests
import { PGlite } from "npm:@electric-sql/pglite@0.3";
import { assertEquals } from "jsr:@std/assert@1";
import MISSIONS from "../functions/_shared/missions.json" with { type: "json" };
import { metricsOf } from "../functions/_shared/metrics.ts";
import { kstDate } from "../functions/_shared/kst.ts";

const dir = new URL("../migrations/", import.meta.url);
const STUB = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create table auth.users (id uuid primary key, is_anonymous boolean not null default true);
  create schema storage; create table storage.buckets (id text primary key, name text, public boolean);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
`;
const A = "00000000-0000-0000-0000-00000000000a";
const B = "00000000-0000-0000-0000-00000000000b";
const BUILD = MISSIONS.minBuild;

async function setup() {
  const pg = new PGlite();
  await pg.exec(STUB);
  const files = [...Deno.readDirSync(dir)].map((f) => f.name).filter((n) => n.endsWith(".sql")).sort();
  for (const f of files) await pg.exec(await Deno.readTextFile(new URL(f, dir)));
  for (const id of [A, B]) {
    await pg.query("insert into auth.users (id) values ($1)", [id]);
    await pg.query("insert into public.players (id, platform, last_seen_at, best_floor) values ($1, 'android', now(), 35)", [id]);
  }
  return pg;
}
type R = { ok: boolean; reason?: string; granted: { txId: string; bundle: Record<string, unknown> }[]; rejected: { key: string; reason: string }[] };
// at = 요청 시각(ISO) - Edge는 p_today·p_week를 안 넘겨 기본값(save_kst_date(now()), comp_season(now()))을 쓴다. 같은 계산을 시각만 바꿔서.
async function claim(pg: PGlite, kind: string, key: unknown, { at = new Date().toISOString(), build = BUILD, player = A } = {}) {
  const { rows } = await pg.query(
    `select public.mission_claim($1, $2, $3::jsonb, $4::jsonb, public.save_kst_date($5::timestamptz), public.comp_season($5::timestamptz), $6) r`,
    [player, kind, JSON.stringify(key), JSON.stringify(MISSIONS), at, build]);
  return (rows[0] as { r: R }).r;
}
const reasons = (r: R) => r.rejected.map((x) => x.reason);
// 기기 지급 확인(claims-granted) 흉내 - 그 사람의 줄 전부.
const granted = (pg: PGlite, player: string) => pg.query("update public.claims set granted_at = now() where player_id = $1", [player]);
const TODAY = kstDate();

Deno.test("일일: 오늘이 아닌 날짜 거절, 같은 날 두 번 = 지급 확인 전이면 같은 줄 다시·확인 뒤면 already, 보상은 서버 config(요일 아이템 + 정령석), min_build", async () => {
  const pg = await setup();
  const yday = kstDate(Date.now() - 86400e3), tmr = kstDate(Date.now() + 86400e3);
  for (const k of [yday, tmr, "2026-1-1", "x"]) assertEquals(reasons(await claim(pg, "daily", k)), ["badKey"]);
  const r = await claim(pg, "daily", TODAY);
  assertEquals(r.granted.length, 1);
  assertEquals(r.granted[0].txId, `msn:d:${TODAY}`);
  const dow = (new Date(`${TODAY}T00:00:00Z`).getUTCDay() + 6) % 7;
  assertEquals(r.granted[0].bundle, { spiritStones: 3, items: MISSIONS.daily.chest.itemsByIsoDay[dow] });
  // 첫 응답이 끊김(granted_at null) = 같은 txId·bundle을 다시 granted로, 줄은 하나 그대로
  assertEquals(await claim(pg, "daily", TODAY), { ok: true, granted: r.granted, rejected: [] });
  await granted(pg, A);
  assertEquals(reasons(await claim(pg, "daily", TODAY)), ["already"]);
  const { rows } = await pg.query("select kind, min_build from public.claims where player_id = $1", [A]);
  assertEquals(rows, [{ kind: "msn", min_build: BUILD }]);
  assertEquals((await claim(pg, "daily", TODAY, { player: B })).granted.length, 1); // 사람마다 따로
});

Deno.test("주간: 일요일 23:59 KST = 그 주, 월요일 00:00 KST = 다음 주", async () => {
  const pg = await setup();
  const sun = "2026-12-06T14:59:00Z", mon = "2026-12-06T15:00:00Z"; // KST 12-06(일) 23:59, 12-07(월) 00:00
  assertEquals(reasons(await claim(pg, "weekly", "2026-W50", { at: sun })), ["badKey"]);
  const r = await claim(pg, "weekly", "2026-W49", { at: sun });
  assertEquals(r.granted, [{ txId: "msn:w:2026-W49", bundle: MISSIONS.weekly.chest }]);
  assertEquals(reasons(await claim(pg, "weekly", "2026-W49", { at: mon })), ["badKey"]);
  assertEquals((await claim(pg, "weekly", "2026-W50", { at: mon })).granted[0].txId, "msn:w:2026-W50");
  await granted(pg, A);
  assertEquals(reasons(await claim(pg, "weekly", "2026-W50", { at: mon })), ["already"]);
  // 일일도 같은 경계: 일요일 23:59에는 12-06만
  assertEquals(reasons(await claim(pg, "daily", "2026-12-07", { at: sun })), ["badKey"]);
  assertEquals((await claim(pg, "daily", "2026-12-07", { at: mon })).granted.length, 1);
});

Deno.test("업적: 여러 개 한 번에, 중복 = already, 층 업적은 best_floor 넘으면 그 줄만 거절, 모르는 id", async () => {
  const pg = await setup();
  const r = await claim(pg, "ach", ["floor_10", "floor_30", "floor_50", "boss_5", "combo_all", "nope", "floor_10"]);
  assertEquals(r.ok, true);
  assertEquals(r.granted.map((g) => g.txId), ["ach:floor_10", "ach:floor_30", "ach:boss_5", "ach:combo_all"]);
  assertEquals(r.granted[0].bundle, { diamonds: 10 });
  assertEquals(r.rejected, [{ key: "floor_50", reason: "floor" }, { key: "nope", reason: "unknown" }, { key: "floor_10", reason: "already" }]);
  // 지급 확인 전: floor_10을 다시 granted로(같은 목록 안 두 번째는 already). 확인 뒤: already.
  const re = await claim(pg, "ach", ["floor_10", "floor_10"]);
  assertEquals([re.granted, reasons(re)], [[{ txId: "ach:floor_10", bundle: { diamonds: 10 } }], ["already"]]);
  await granted(pg, A);
  const again = await claim(pg, "ach", ["floor_10", "boss_5", "floor_20"]);
  assertEquals(again.granted.map((g) => g.txId), ["ach:floor_20"]);
  assertEquals(reasons(again), ["already", "already"]);
  // best_floor가 오르면 받는다(null = 0)
  await pg.query("update public.players set best_floor = 50 where id = $1", [A]);
  assertEquals((await claim(pg, "ach", ["floor_50"])).granted.length, 1);
  await pg.query("update public.players set best_floor = null where id = $1", [B]);
  assertEquals(reasons(await claim(pg, "ach", ["floor_10"], { player: B })), ["floor"]);
  const { rows } = await pg.query("select count(*)::int n from public.claims where player_id = $1 and kind = 'ach' and min_build = $2", [A, BUILD]);
  assertEquals(rows, [{ n: 6 }]);
});

Deno.test("v1.2 업적: 새 id 받기(보상은 서버 표), 층 300은 best_floor 부족이면 거절, 표 100단계·다이아 900·정령석 630", async () => {
  const steps = MISSIONS.achievements.flatMap((l) => l.steps);
  const sum = (k: "diamonds" | "spiritStones") => steps.reduce((n, s) => n + ((s.bundle as Record<string, number>)[k] ?? 0), 0);
  assertEquals([steps.length, new Set(steps.map((s) => s.id)).size, sum("diamonds"), sum("spiritStones")], [100, 100, 900, 630]);
  const pg = await setup();
  await pg.query("update public.players set best_floor = 299 where id = $1", [A]);
  const r = await claim(pg, "ach", ["kills_1000", "item_200", "chain_15", "season_4", "wchest_52", "guard_one_300", "floor_250", "floor_300"]);
  assertEquals(r.granted.map((g) => g.txId), ["ach:kills_1000", "ach:item_200", "ach:chain_15", "ach:season_4", "ach:wchest_52", "ach:guard_one_300", "ach:floor_250"]);
  assertEquals(r.granted.map((g) => g.bundle), [{ spiritStones: 5 }, { items: { scythe_h: 3 } }, { diamonds: 15 }, { spiritStones: 10 }, { diamonds: 20 }, { diamonds: 30 }, { diamonds: 20 }]);
  assertEquals(r.rejected, [{ key: "floor_300", reason: "floor" }]);
  await pg.query("update public.players set best_floor = 300 where id = $1", [A]);
  assertEquals((await claim(pg, "ach", ["floor_300"])).granted, [{ txId: "ach:floor_300", bundle: { diamonds: 30 } }]);
});

Deno.test("요청 전체 거절: 70개 넘는 목록·빈 목록·잘못된 모양, banned, 옛 빌드", async () => {
  const pg = await setup();
  const ids = MISSIONS.achievements.flatMap((l) => l.steps.map((s) => s.id));
  const many = Array.from({ length: 71 }, (_, i) => ids[i % ids.length]);
  for (const [kind, key] of [["ach", many], ["ach", []], ["ach", [1]], ["ach", "floor_10"], ["daily", [TODAY]], ["x", TODAY], ["daily", null]] as const) {
    assertEquals((await claim(pg, kind, key)).reason, "badRequest", `${kind} ${JSON.stringify(key)?.slice(0, 30)}`);
  }
  assertEquals((await claim(pg, "ach", many.slice(0, 70))).ok, true);
  assertEquals((await claim(pg, "daily", TODAY, { build: BUILD - 1 })).reason, "updateRequired");
  await pg.query("update public.players set banned = true where id = $1", [B]);
  assertEquals((await claim(pg, "daily", TODAY, { player: B })).reason, "banned");
  const { rows } = await pg.query("select count(*)::int n from public.claims where player_id = $1", [B]);
  assertEquals(rows, [{ n: 0 }]);
});

Deno.test("claims_prune: msn:d·att 7일, msn:w 14일 지난 것만, 업적·다른 종류·지급 확인 전 줄은 남김", async () => {
  const pg = await setup();
  const today = "2026-12-20";
  const ago = (n: number) => `${new Date(Date.parse(`${today}T03:00:00Z`) - n * 86400e3).toISOString()}`; // KST 정오 n일 전
  const put = (tx: string, kind: string, days: number, granted = true) =>
    pg.query("insert into public.claims (player_id, tx_id, kind, bundle, claimed_at, granted_at) values ($1, $2, $3, '{}', $4, $5)",
      [A, tx, kind, ago(days), granted ? ago(days) : null]);
  await put("msn:d:old", "msn", 8);
  await put("msn:d:keep", "msn", 7);
  await put("msn:d:pending", "msn", 30, false);
  await put("att:old", "att", 8);
  await put("att:keep", "att", 7);
  await put("msn:w:old", "msn", 15);
  await put("msn:w:keep", "msn", 14);
  await put("ach:floor_10", "ach", 400);
  await put("mail:1", "mail", 400);
  const { rows } = await pg.query("select public.claims_prune($1) r", [today]);
  assertEquals((rows[0] as { r: unknown }).r, { ok: true, deleted: 3 });
  const left = (await pg.query("select tx_id from public.claims order by tx_id")).rows.map((r) => (r as { tx_id: string }).tx_id);
  assertEquals(left, ["ach:floor_10", "att:keep", "mail:1", "msn:d:keep", "msn:d:pending", "msn:w:keep"]);
});

Deno.test("지표: missions(0~4)·dChest 받기, 다시 보내면 큰 값·한 번 true면 true", async () => {
  const pg = await setup();
  const base = { day: TODAY, sessions: 1, playSec: 60, clears: 0, fails: 0, ads: 0, bestFloor: 35 };
  assertEquals(metricsOf({ ...base, missions: 5 }), null);
  assertEquals(metricsOf({ ...base, dChest: 1 }), null);
  assertEquals([metricsOf(base)?.missions, metricsOf(base)?.dChest], [0, false]);
  const put = (m: unknown) => pg.query("select public.metrics_put($1, 17, $2::jsonb, false)", [A, JSON.stringify(m)]);
  await put(metricsOf({ ...base, missions: 3, dChest: true }));
  await put(metricsOf({ ...base, missions: 2 }));
  const { rows } = await pg.query("select missions, d_chest, floors from public.player_days where player_id = $1", [A]);
  assertEquals(rows, [{ missions: 3, d_chest: true, floors: null }]); // floors JSON null 두 번 = 실패 없이 null
  await put(metricsOf({ ...base, floors: { "35": [1, 0] } }));
  assertEquals((await pg.query("select floors from public.player_days where player_id = $1", [A])).rows, [{ floors: { "35": [1, 0] } }]);
});
