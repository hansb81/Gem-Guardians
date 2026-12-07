// 지표 A단계(docs/metrics.md §2, §4) - _shared/metrics.ts + metrics_put + metrics_nightly. PGlite 방식(delete_test 참고).
// 실행: deno test -A --no-check server/supabase/tests
import { PGlite } from "npm:@electric-sql/pglite@0.3";
import { assert, assertEquals } from "jsr:@std/assert@1";
import { metricsOf, metricsPut } from "../functions/_shared/metrics.ts";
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
const C = "00000000-0000-0000-0000-00000000000c";
const NOW = Date.now();
const TODAY = kstDate(NOW);
const YDAY = kstDate(NOW - 86400e3);

async function setup() {
  const pg = new PGlite();
  await pg.exec(STUB);
  const files = [...Deno.readDirSync(dir)].map((f) => f.name).filter((n) => n.endsWith(".sql")).sort();
  for (const f of files) await pg.exec(await Deno.readTextFile(new URL(f, dir)));
  for (const id of [A, B, C]) {
    await pg.query("insert into auth.users (id) values ($1)", [id]);
    await pg.query("insert into public.players (id, platform, last_seen_at) values ($1, 'android', now())", [id]);
  }
  return pg;
}
const rows = async (pg: PGlite, sql: string, args: unknown[] = []) => (await pg.query(sql, args)).rows as Record<string, unknown>[];

// supabase-js 흉내: metrics_put rpc + server_log insert.
function fakeDb(pg: PGlite, { rpcFails = false } = {}) {
  return {
    // supabase-js는 jsonb 인자 null도 JSON 값으로 보낸다(admin_test와 같은 가정) - SQL은 둘 다 받는다.
    async rpc(fn: string, a: { p_player: string; p_build: number; p_metrics: unknown; p_visit: boolean }) {
      if (rpcFails) return { data: null, error: { message: "boom" } };
      await pg.query(`select public.${fn}($1, $2, $3::jsonb, $4)`, [a.p_player, a.p_build, JSON.stringify(a.p_metrics), a.p_visit]);
      return { data: null, error: null };
    },
    from: (_t: string) => ({
      insert: async (r: Record<string, unknown>) => {
        await pg.query("insert into public.server_log (source, level, body) values ($1, $2, $3)", [r.source, r.level, r.body]);
        return { error: null };
      },
    }),
  };
}
const bundle = (extra: Record<string, unknown> = {}) => ({
  day: TODAY, sessions: 3, playSec: 600, clears: 5, fails: 2, ads: 1, bestFloor: 12,
  floors: { "11": [2, 1], "12": [3, 1] }, tutorial: "done", errors: [], ...extra,
});
const day = async (pg: PGlite, id = A, d = TODAY) =>
  (await rows(pg, "select sessions, play_sec, clears, fails, ads, best_floor, floors, app_build from public.player_days where player_id = $1 and day = $2", [id, d]))[0];
// KST 날짜 d 정오에 가입
const createdOn = (pg: PGlite, id: string, d: string) =>
  pg.query("update public.players set created_at = (($2::date)::timestamp + interval '3 hours') at time zone 'UTC' where id = $1", [id, d]);
const addDay = (pg: PGlite, id: string, d: string, floors: unknown = null) =>
  pg.query("insert into public.player_days (player_id, day, platform, floors) values ($1, $2, 'android', $3::jsonb)", [id, d, floors && JSON.stringify(floors)]);
const shift = (d: string, n: number) => new Date(Date.parse(d) + n * 86400e3).toISOString().slice(0, 10);

Deno.test("같은 묶음 두 번 = 값 그대로, 작은 값으로 덮지 않음, floors 층마다 큰 값, players 갱신", async () => {
  const pg = await setup();
  const db = fakeDb(pg);
  await metricsPut(db, A, bundle(), 17, { now: NOW });
  const first = await day(pg);
  await metricsPut(db, A, bundle(), 17, { now: NOW });
  assertEquals(await day(pg), first);
  assertEquals(first, { sessions: 3, play_sec: 600, clears: 5, fails: 2, ads: 1, best_floor: 12, floors: { "11": [2, 1], "12": [3, 1] }, app_build: 17 });
  await metricsPut(db, A, bundle({ sessions: 2, playSec: 900, floors: { "12": [1, 4], "13": [0, 1] } }), 18, { now: NOW });
  const d = await day(pg);
  assertEquals([d.sessions, d.play_sec, d.app_build], [3, 900, 18]);
  assertEquals(d.floors, { "11": [2, 1], "12": [3, 4], "13": [0, 1] });
  const [p] = await rows(pg, "select best_floor, tutorial_skipped, tutorial_done_at from public.players where id = $1", [A]);
  assertEquals([p.best_floor, p.tutorial_skipped], [12, false]);
  // 이미 완료면 skipped가 와도 그대로
  await metricsPut(db, A, bundle({ tutorial: "skipped" }), 18, { now: NOW });
  const [p2] = await rows(pg, "select tutorial_skipped, tutorial_done_at from public.players where id = $1", [A]);
  assertEquals(p2, { tutorial_skipped: false, tutorial_done_at: p.tutorial_done_at });
});

Deno.test("day: 오늘·어제만, 그제·내일은 무시", async () => {
  const pg = await setup();
  const db = fakeDb(pg);
  await metricsPut(db, A, bundle({ day: YDAY }), 1, { now: NOW });
  await metricsPut(db, A, bundle({ day: kstDate(NOW - 2 * 86400e3) }), 1, { now: NOW });
  await metricsPut(db, A, bundle({ day: kstDate(NOW + 86400e3) }), 1, { now: NOW });
  assertEquals((await rows(pg, "select day::text d from public.player_days")).map((r) => r.d), [YDAY]);
});

Deno.test("이상한 값 거절, errors 5개·길이 자름, 없는 숫자 = 0", () => {
  for (const bad of [
    { sessions: -1 }, { playSec: 86401 }, { clears: 1.5 }, { ads: "3" }, { bestFloor: 10001 },
    { floors: { "0": [1, 0] } }, { floors: { "10001": [1, 0] } }, { floors: { "5": [1001, 0] } }, { floors: { "5": [1] } },
    { floors: { "05": [1, 0] } }, { floors: [] }, { tutorial: "yes" }, { errors: "x" }, { errors: [{ message: 3 }] },
    { day: "2026-13-40" },
  ]) assertEquals(metricsOf(bundle(bad), NOW), null, JSON.stringify(bad));
  assertEquals(metricsOf(null, NOW), null);
  const m = metricsOf({ day: TODAY, errors: Array.from({ length: 8 }, (_, i) => ({ message: "e".repeat(400) + i, stack: "s".repeat(900) })) }, NOW)!;
  assertEquals([m.sessions, m.bestFloor, m.floors, m.tutorial], [0, 0, null, null]);
  assertEquals(m.errors.length, 5);
  assertEquals([m.errors[0].message.length, m.errors[0].stack!.length], [300, 800]);
});

Deno.test("실패해도 던지지 않고 server_log만", async () => {
  const pg = await setup();
  await metricsPut(fakeDb(pg, { rpcFails: true }), A, bundle(), 1, { now: NOW });
  assertEquals((await rows(pg, "select level from public.server_log where source = 'metrics'")).length, 1);
});

Deno.test("코호트 D1/D3/D7, 아직 안 지난 칸 null, 제외 대상(metrics_excluded·banned·병합) 빠짐", async () => {
  const pg = await setup();
  const D = "00000000-0000-0000-0000-00000000000d";
  await pg.query("insert into auth.users (id) values ($1)", [D]);
  await pg.query("insert into public.players (id, platform) values ($1, 'android')", [D]);
  const c = shift(TODAY, -10);
  for (const id of [A, B, C, D]) await createdOn(pg, id, c);
  await addDay(pg, A, shift(c, 1));
  await addDay(pg, A, shift(c, 7));
  await addDay(pg, B, shift(c, 3));
  await addDay(pg, C, shift(c, 1));
  await addDay(pg, D, shift(c, 1));
  await pg.query("update public.players set metrics_excluded = true where id = $1", [C]);
  await pg.query("insert into public.player_merges (from_player, to_player, keep) values ($1, $2, 'b')", [D, A]);
  await pg.query("select public.metrics_nightly($1::date)", [TODAY]);
  const [r] = await rows(pg, "select platform, installs, d1, d3, d7, d14, d30 from public.cohort_days where cohort_day = $1", [c]);
  assertEquals(r, { platform: "android", installs: 2, d1: 1, d3: 1, d7: 1, d14: null, d30: null });
  // 어제 코호트는 D1도 아직(오늘이 안 끝남)
  await createdOn(pg, B, YDAY);
  await pg.query("select public.metrics_nightly($1::date)", [TODAY]);
  const [y] = await rows(pg, "select installs, d1 from public.cohort_days where cohort_day = $1", [YDAY]);
  assertEquals(y, { installs: 1, d1: null });
});

Deno.test("floors: floorDays 지난 것 -> floor_weeks(월요일 주) 더하고 null, 최근 것은 그대로, 다시 돌려도 두 번 안 더함", async () => {
  const pg = await setup();
  const old = "2026-11-25"; // 수요일 -> 주 2026-11-23
  await addDay(pg, A, old, { "12": [3, 1], "13": [0, 2] });
  await addDay(pg, B, old, { "12": [1, 1] });
  await addDay(pg, C, old, { "12": [9, 9] });
  await pg.query("update public.players set metrics_excluded = true where id = $1", [C]);
  await addDay(pg, A, "2026-11-30", { "12": [5, 5] });
  for (let i = 0; i < 2; i++) await pg.query("select public.metrics_nightly('2026-12-03'::date)");
  assertEquals(await rows(pg, "select week::text, floor, clears, fails, players from public.floor_weeks order by floor"), [
    { week: "2026-11-23", floor: 12, clears: 4, fails: 2, players: 2 },
    { week: "2026-11-23", floor: 13, clears: 0, fails: 2, players: 1 },
  ]);
  assertEquals((await rows(pg, "select day::text d from public.player_days where floors is not null")).map((r) => r.d), ["2026-11-30"]);
});

Deno.test("보관: player_days 120일, client_errors 90일", async () => {
  const pg = await setup();
  await addDay(pg, A, "2026-08-04"); // 2026-12-02 - 120 = 08-04: 남음
  await addDay(pg, A, "2026-08-03");
  await pg.query("insert into public.client_errors (hash, message, last_at) values ('a', 'x', '2026-09-01T00:00:00Z'), ('b', 'y', now())");
  const r = await rows(pg, "select public.metrics_nightly('2026-12-02'::date) r");
  assertEquals((await rows(pg, "select day::text d from public.player_days")).map((x) => x.d), ["2026-08-04"]);
  assertEquals((await rows(pg, "select hash from public.client_errors")).map((x) => x.hash), ["b"]);
  assertEquals((r[0].r as { daysDeleted: number }).daysDeleted, 1);
});

Deno.test("오류: 같은 해시 count+1, 2000줄 차면 새 해시 버림", async () => {
  const pg = await setup();
  const db = fakeDb(pg);
  const err = { message: "TypeError: x", stack: "at a (game.js:1)\nat b" };
  await metricsPut(db, A, bundle({ errors: [err] }), 1, { now: NOW });
  await metricsPut(db, B, bundle({ errors: [{ ...err, stack: "at a (game.js:1)\nat other" }] }), 2, { now: NOW }); // 첫 줄 같음 = 같은 해시
  assertEquals(await rows(pg, "select count, app_build from public.client_errors"), [{ count: 2, app_build: 2 }]);
  await pg.query("insert into public.client_errors (hash, message) select 'h' || g, 'm' from generate_series(1, 1999) g");
  await metricsPut(db, A, bundle({ errors: [{ message: "new one" }, err] }), 1, { now: NOW });
  assertEquals((await rows(pg, "select count(*)::int n from public.client_errors"))[0].n, 2000);
  assertEquals((await rows(pg, "select count from public.client_errors where message = 'TypeError: x'"))[0].count, 3);
});

Deno.test("daily_kpi: 어제 DAU·신규·평균, 제외 대상 빠짐", async () => {
  const pg = await setup();
  await createdOn(pg, A, YDAY);
  await pg.query("insert into public.player_days (player_id, day, platform, play_sec, sessions) values ($1, $3, 'android', 100, 2), ($2, $3, 'android', 300, 4)", [A, B, YDAY]);
  await pg.query("update public.players set banned = true where id = $1", [C]);
  await addDay(pg, C, YDAY);
  await pg.query("select public.metrics_nightly($1::date)", [TODAY]);
  assertEquals(await rows(pg, "select platform, dau, new, play_sec_avg, sessions_avg::float s from public.daily_kpi where day = $1", [YDAY]),
    [{ platform: "android", dau: 2, new: 1, play_sec_avg: 200, s: 3 }]);
});

Deno.test("Sandbox 결제(웹 raw._env = test, 안드로이드 원스토어 SANDBOX 토큰)는 v_sales_daily·daily_kpi 매출에서 빠지고 운영·안드로이드 결제는 그대로", async () => {
  const pg = await setup();
  const at = `${YDAY}T12:00:00+09:00`;
  const buy = (id: string, store: string, order: string, price: number, raw: unknown) => pg.query(
    `insert into public.purchases (player_id, store, product_key, order_id, price_krw, status, tx_id, raw, purchased_at)
     values ($1, $2, 'dia.0', $3, $4, 'granted', 'iap:dia.0:' || $3, $5::jsonb, $6)`, [id, store, order, price, JSON.stringify(raw), at]);
  await buy(A, 'onestore_web', 'W1', 1100, { _env: 'prod' });
  await buy(B, 'onestore_web', 'W2', 5500, { _env: 'test' });
  await buy(C, 'onestore', 'O1', 3300, { purchaseId: 'P' });
  await buy(C, 'onestore', 'SANDBOXT0001', 9900, { purchaseId: 'P2' });
  assertEquals(await rows(pg, "select store, n::int, krw::int from public.v_sales_daily where kst_date = $1 order by store", [YDAY]),
    [{ store: 'onestore', n: 1, krw: 3300 }, { store: 'onestore_web', n: 1, krw: 1100 }]);
  await pg.query("select public.metrics_nightly($1::date)", [TODAY]);
  assertEquals(await rows(pg, "select platform, payers, revenue from public.daily_kpi where day = $1 and revenue > 0 order by platform", [YDAY]),
    [{ platform: 'onestore', payers: 1, revenue: 3300 }, { platform: 'onestore-web', payers: 1, revenue: 1100 }]);
});

Deno.test("관리자: summary·sizes가 돌고, 계정 삭제 시 player_days 같이 삭제", async () => {
  const pg = await setup();
  await metricsPut(fakeDb(pg), A, bundle(), 1, { now: NOW });
  await pg.query("select public.metrics_nightly($1::date)", [TODAY]);
  const [s] = await rows(pg, "select public.admin_metrics_summary($1::date, $2::date, null) r", [shift(TODAY, -30), TODAY]);
  const sum = s.r as { ok: boolean; funnel: { installs: number; tutorial: number; floors: Record<string, number> } };
  assertEquals([sum.ok, sum.funnel.installs, sum.funnel.tutorial, sum.funnel.floors["10"], sum.funnel.floors["20"]], [true, 3, 1, 1, 0]);
  const [z] = await rows(pg, "select public.admin_metrics_sizes() r");
  assert((z.r as { tables: { table: string }[] }).tables.some((t) => t.table === "player_days"));
  await pg.query("delete from auth.users where id = $1", [A]);
  assertEquals((await rows(pg, "select 1 from public.player_days where player_id = $1", [A])).length, 0);
});

Deno.test("묶음 없는 hello(visit) = 오늘 sessions 1, 묶음 오면 GREATEST, 그 뒤 hello는 그대로", async () => {
  const pg = await setup();
  const db = fakeDb(pg);
  await metricsPut(db, A, undefined, 5, { visit: true, now: NOW }); // (a)
  assertEquals(await day(pg), { sessions: 1, play_sec: 0, clears: 0, fails: 0, ads: 0, best_floor: 0, floors: null, app_build: 5 });
  assertEquals((await rows(pg, "select platform from public.player_days"))[0].platform, "android");
  await metricsPut(db, A, bundle(), 6, { visit: true, now: NOW }); // (b)
  assertEquals((await day(pg)).sessions, 3);
  await metricsPut(db, A, null, 7, { visit: true, now: NOW }); // (c)
  assertEquals([(await day(pg)).sessions, (await day(pg)).app_build], [3, 6]);
  // save-put(visit 아님)은 묶음 없으면 아무것도 안 함
  await metricsPut(db, B, undefined, 5, { now: NOW });
  assertEquals((await rows(pg, "select 1 from public.player_days where player_id = $1", [B])).length, 0);
});

Deno.test("오류 first_build: 처음 값 그대로, app_build는 마지막 값", async () => {
  const pg = await setup();
  const db = fakeDb(pg);
  const err = { message: "RangeError: y", stack: "at f (x.js:2)" };
  await metricsPut(db, A, bundle({ errors: [err] }), 17, { now: NOW });
  await metricsPut(db, B, bundle({ errors: [err] }), 18, { now: NOW });
  assertEquals(await rows(pg, "select first_build, app_build, count from public.client_errors"), [{ first_build: 17, app_build: 18, count: 2 }]);
  const [s] = await rows(pg, "select public.admin_metrics_summary(current_date - 1, current_date, null) r");
  assertEquals((s.r as { errors: { first_build: number }[] }).errors[0].first_build, 17);
});

Deno.test("제외 대상은 묶음 없는 접속만 있어도 코호트에 안 들어감", async () => {
  const pg = await setup();
  const c = shift(TODAY, -3);
  for (const id of [A, B]) await createdOn(pg, id, c);
  await pg.query("update public.players set metrics_excluded = true where id = $1", [B]);
  const db = fakeDb(pg);
  for (const id of [A, B]) await metricsPut(db, id, undefined, 1, { visit: true, now: NOW });
  for (const id of [A, B]) await addDay(pg, id, shift(c, 1));
  await pg.query("select public.metrics_nightly($1::date)", [TODAY]);
  assertEquals(await rows(pg, "select installs, d1 from public.cohort_days where cohort_day = $1", [c]), [{ installs: 1, d1: 1 }]);
});

Deno.test("어제 묶음을 실은 hello = 어제 줄 + 오늘 줄(sessions 1), save-put은 오늘 줄 안 만듦", async () => {
  const pg = await setup();
  const db = fakeDb(pg);
  await metricsPut(db, A, bundle({ day: YDAY, sessions: 4 }), 1, { visit: true, now: NOW });
  assertEquals(await rows(pg, "select day::text d, sessions from public.player_days order by day"), [{ d: YDAY, sessions: 4 }, { d: TODAY, sessions: 1 }]);
  await metricsPut(db, B, bundle({ day: YDAY }), 1, { now: NOW });
  assertEquals((await rows(pg, "select day::text d from public.player_days where player_id = $1", [B])).map((r) => r.d), [YDAY]);
  // 옛 Edge(3인자, 묶음 null) 호출도 오늘 접속
  await pg.query("select public.metrics_put($1, 1, null)", [C]);
  assertEquals((await rows(pg, "select sessions from public.player_days where player_id = $1", [C]))[0].sessions, 1);
});
