// 환생 서버(docs/rebirth.md 8장): _shared/rebirth.ts 공식 == src/core/rebirth/rebirth.js, save-put 환생 블록 검사·유지,
// save 요약 rebirths, 일반 순위표 줄 rebirths, 지표 이벤트 rebirth. saves_test와 같은 PGlite 방식.
// 실행: deno test -A --no-check server/supabase/tests
import { PGlite } from "npm:@electric-sql/pglite@0.3";
import { assert, assertEquals } from "jsr:@std/assert@1";
import { saveGet, savePut } from "../functions/_shared/save.ts";
import { metricsOf, metricsPut } from "../functions/_shared/metrics.ts";
import { kstDate } from "../functions/_shared/kst.ts";
import { perkSpent, rebirthCheck, rebirthOf, STONE_SLACK, stonesFor } from "../functions/_shared/rebirth.ts";
import SERVER_CFG from "../functions/_shared/rebirth.json" with { type: "json" };
// @ts-ignore 클라이언트 JS(타입 없음)
import { perkCost, PERK_IDS, stonesFor as clientStonesFor } from "../../../src/core/rebirth/rebirth.js";

const dir = new URL("../migrations/", import.meta.url);
const STUB = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create table auth.users (id uuid primary key);
  create schema storage; create table storage.buckets (id text primary key, name text, public boolean);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
`;
const A = "00000000-0000-0000-0000-00000000000a";
const B = "00000000-0000-0000-0000-00000000000b";

async function setup() {
  const pg = new PGlite();
  await pg.exec(STUB);
  const files = [...Deno.readDirSync(dir)].map((f) => f.name).filter((n) => n.endsWith(".sql")).sort();
  for (const f of files) await pg.exec(await Deno.readTextFile(new URL(f, dir)));
  for (const id of [A, B]) {
    await pg.query("insert into auth.users values ($1)", [id]);
    await pg.query("insert into public.players (id, platform, last_seen_at) values ($1, 'android', now())", [id]);
  }
  return pg;
}

// supabase-js 흉내(saves_test + insert): rpc, from(t).select(c).eq().maybeSingle(), update().eq(), insert(row).
function pgdb(pg: PGlite) {
  return {
    async rpc(fn: string, args: Record<string, unknown>) {
      const names = Object.keys(args);
      try {
        const r = await pg.query<{ r: unknown }>(
          `select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(", ")}) r`, names.map((n) => args[n]));
        return { data: r.rows[0].r, error: null };
      } catch (e) {
        return { data: null, error: String(e) };
      }
    },
    from(table: string) {
      return {
        async insert(row: Record<string, unknown>) {
          const ks = Object.keys(row);
          await pg.query(`insert into public.${table} (${ks.join(", ")}) values (${ks.map((_, i) => `$${i + 1}`).join(", ")})`, ks.map((k) => row[k]));
          return { data: null, error: null };
        },
        update(patch: Record<string, unknown>) {
          return {
            async eq(c: string, v: unknown) {
              const ks = Object.keys(patch);
              await pg.query(`update public.${table} set ${ks.map((k, i) => `${k} = $${i + 1}`).join(", ")} where ${c} = $${ks.length + 1}`,
                [...ks.map((k) => patch[k]), v]);
              return { data: null, error: null };
            },
          };
        },
        select(cols: string) {
          const where: [string, unknown][] = [];
          const q = {
            eq(c: string, v: unknown) {
              where.push([c, v]);
              return q;
            },
            async maybeSingle() {
              const r = await pg.query(`select ${cols} from public.${table} where ${where.map(([c], i) => `${c} = $${i + 1}`).join(" and ")} limit 1`,
                where.map(([, v]) => v));
              return { data: r.rows[0] ?? null, error: null };
            },
          };
          return q;
        },
      };
    },
  };
}

const PERKS0 = { atk: 0, gold: 0, start: 0, wall: 0, spirit: 0 };
const RB = (o: Record<string, unknown> = {}) => ({ count: 0, stones: 0, stonesTotal: 0, perks: PERKS0, runBest: 700, runStart: 1, runBestBefore: 0, runSec: 0, ...o });
const DATA = { saveVersion: 3, gold: 120, diamonds: 50, floor: 700, bestFloor: 700, towerLevels: [3, 2, 2, 1, 1] };
type Res = { ok: boolean; reason?: string; rev?: number; server?: { rev: number; summary: Record<string, unknown>; appBuild?: number } | null };
const put = (pg: PGlite, body: Record<string, unknown>) =>
  savePut(pgdb(pg), A, { deviceId: "dev-1", appVersion: "1.1.0", ...body }) as Promise<Res>;
const rows = async (pg: PGlite, sql: string, args: unknown[] = []) => (await pg.query(sql, args)).rows as Record<string, unknown>[];
const logs = (pg: PGlite) => rows(pg, "select body from public.server_log where source = 'save-put' and body ->> 'kind' = 'rebirth' order by id");

Deno.test("공식: 서버 stonesFor·perkSpent == 클라이언트 stonesFor·perkCost 합(1~3000층, 레벨 0~최대/200)", () => {
  for (let f = 1; f <= 3000; f++) assertEquals(stonesFor(f), clientStonesFor(SERVER_CFG, f), `층 ${f}`);
  for (const id of PERK_IDS as ("atk" | "gold" | "start" | "wall" | "spirit")[]) {
    const max = (SERVER_CFG.perks[id] as { maxLv: number | null }).maxLv ?? 200;
    let sum = 0;
    for (let lv = 0; lv <= max; lv++) {
      assertEquals(perkSpent(id, lv), sum, `${id} ${lv}`);
      if (lv < max) sum += perkCost(SERVER_CFG, id, lv);
    }
    if ((SERVER_CFG.perks[id] as { maxLv: number | null }).maxLv != null) assertEquals(perkSpent(id, max + 1), Infinity);
  }
});

Deno.test("rebirthCheck: 줄면 count, +1번에 stonesFor(최고층)+10까지, 여러 번이면 곱, 특성 비용 > 누적이면 perks", () => {
  const z = rebirthOf(null);
  const lim = stonesFor(700) + STONE_SLACK;
  assertEquals(rebirthCheck(rebirthOf({ count: 2 }), rebirthOf({ count: 1 }), 700), "count");
  assertEquals(rebirthCheck(z, rebirthOf({ count: 1, stonesTotal: lim }), 700), null);
  assertEquals(rebirthCheck(z, rebirthOf({ count: 1, stonesTotal: lim + 1 }), 700), "stones");
  assertEquals(rebirthCheck(z, rebirthOf({ count: 0, stonesTotal: 1 }), 700), "stones", "환생 없이 누적만 늘어남");
  assertEquals(rebirthCheck(z, rebirthOf({ count: 3, stonesTotal: 3 * lim }), 700), null, "오프라인 3번");
  assertEquals(rebirthCheck(z, rebirthOf({ count: 1, stonesTotal: 4, perks: { atk: 1 } }), 700), null, "atk 1레벨 = 4");
  assertEquals(rebirthCheck(z, rebirthOf({ count: 1, stonesTotal: 3, perks: { atk: 1 } }), 700), "perks");
  assertEquals(rebirthCheck(z, rebirthOf({ count: 1, stonesTotal: 80, perks: { gold: 6 } }), 700), "perks", "최대 레벨 넘음");
  assertEquals(rebirthCheck(z, rebirthOf({ count: 1, stonesTotal: 80, perks: { atk: 1e12 } }), 700), "perks", "아주 큰 레벨도 바로");
  assertEquals(rebirthOf("x"), z);
});

Deno.test("save-put: 블록 없는 요청(구버전 앱)은 서버 블록 유지, 요약 rebirths·rebirthStonesTotal", async () => {
  const pg = await setup();
  assertEquals((await put(pg, { baseRev: 0, data: DATA })).rev, 1);
  assertEquals((await saveGet(pgdb(pg), A)).save?.summary, { bestFloor: 700, floor: 700, diamonds: 50, gold: 120, towerSum: 9, tutorialDone: false, rebirths: 0, rebirthStonesTotal: 0 });
  const rb = RB({ count: 1, stones: 70, stonesTotal: 70, runBest: 631 });
  assertEquals((await put(pg, { baseRev: 1, data: { ...DATA, rebirth: rb } })).rev, 2);
  assertEquals((await put(pg, { baseRev: 2, data: { ...DATA, gold: 5 } })).rev, 3, "구버전 앱(블록 없음)");
  const g = (await saveGet(pgdb(pg), A)).save!;
  assertEquals((g.data as { rebirth: unknown }).rebirth, rb);
  assertEquals((g.data as { gold: number }).gold, 5);
  assertEquals([g.summary as Record<string, unknown>].map((s) => [s.rebirths, s.rebirthStonesTotal])[0], [1, 70]);
  assertEquals((await put(pg, { baseRev: 0, force: true, data: DATA })).ok, true, "구버전 force도 유지");
  assertEquals(((await saveGet(pgdb(pg), A)).save!.data as { rebirth: unknown }).rebirth, rb);
  assertEquals((await logs(pg)).length, 0);
});

Deno.test("save-put: count 감소 = 충돌(server 요약에 rebirths) + 로그, force면 통과 + 로그", async () => {
  const pg = await setup();
  await put(pg, { baseRev: 0, data: { ...DATA, rebirth: RB({ count: 2, stonesTotal: 100, stones: 100 }) } });
  const c = await put(pg, { baseRev: 1, data: { ...DATA, rebirth: RB({ count: 1, stonesTotal: 50 }) } });
  assertEquals(c.reason, "conflict");
  assertEquals(c.server?.rev, 1);
  assertEquals(c.server?.summary.rebirths, 2);
  assertEquals(c.server?.appBuild, 0);
  assertEquals((await saveGet(pgdb(pg), A)).save?.rev, 1, "저장 안 됨");
  assertEquals((await put(pg, { baseRev: 0, force: true, data: { ...DATA, rebirth: RB({ count: 1, stonesTotal: 50 }) } })).rev, 2);
  assertEquals((await logs(pg)).map((r) => [(r.body as { why: string }).why, (r.body as { force: boolean }).force]), [["count", false], ["count", true]]);
});

Deno.test("save-put: 환생석 급증·특성 비용 초과 = reason rebirth + 로그, 저장 안 됨(force여도)", async () => {
  const pg = await setup();
  await put(pg, { baseRev: 0, data: DATA });
  const lim = stonesFor(700) + STONE_SLACK;
  assertEquals((await put(pg, { baseRev: 1, data: { ...DATA, rebirth: RB({ count: 1, stonesTotal: lim + 1 }) } })).reason, "rebirth");
  assertEquals((await put(pg, { baseRev: 1, force: true, data: { ...DATA, rebirth: RB({ count: 1, stonesTotal: 3, perks: { ...PERKS0, atk: 1 } }) } })).reason, "rebirth");
  assertEquals((await saveGet(pgdb(pg), A)).save?.rev, 1);
  assertEquals((await logs(pg)).map((r) => (r.body as { why: string }).why), ["stones", "perks"]);
  assertEquals((await put(pg, { baseRev: 1, data: { ...DATA, rebirth: RB({ count: 1, stonesTotal: lim, stones: lim - 4, perks: { ...PERKS0, atk: 1 } }) } })).rev, 2);
});

Deno.test("순위표 줄 rebirths(save 요약, save 없음 = 0), 정렬은 최고 층·먼저 닿은 순 그대로", async () => {
  const pg = await setup();
  await pg.query("update public.players set nickname = 'a' where id = $1", [A]);
  await pg.query("update public.players set nickname = 'b' where id = $1", [B]);
  await pg.query("insert into public.normal_best (player_id, best_floor, reached_at) values ($1, 700, now() - interval '1 hour'), ($2, 700, now())", [B, A]);
  await put(pg, { baseRev: 0, data: { ...DATA, rebirth: RB({ count: 3 }) } });
  const top = await rows(pg, "select nickname, rank, rebirths from public.rank_normal_top(10)");
  assertEquals(top.map((r) => [r.nickname, Number(r.rank), r.rebirths]), [["b", 1, 0], ["a", 2, 3]]);
});

Deno.test("지표 이벤트 rebirth: metricsOf 검사, (플레이어, count) 한 번만, 관리자 하루 환생 수", async () => {
  const NOW = Date.now(), TODAY = kstDate(NOW);
  const ev = { count: 1, runBest: 712, stones: 120, playMinutes: 540 };
  assertEquals(metricsOf({ day: TODAY, rebirths: [ev] }, NOW)?.rebirths, [ev]);
  assertEquals(metricsOf({ day: TODAY }, NOW)?.rebirths, [], "옛 앱");
  for (const bad of [[{ ...ev, count: 0 }], [{ ...ev, stones: -1 }], [{ ...ev, runBest: 1.5 }], "x", Array(21).fill(ev)]) {
    assertEquals(metricsOf({ day: TODAY, rebirths: bad }, NOW), null, JSON.stringify(bad).slice(0, 40));
  }
  const pg = await setup();
  const db = pgdb(pg);
  await metricsPut(db, A, { day: TODAY, sessions: 1, rebirths: [ev] }, 18);
  await metricsPut(db, A, { day: TODAY, sessions: 1, rebirths: [ev, { ...ev, count: 2 }] }, 18); // 다시 보낸 1번은 그대로
  await metricsPut(db, B, { day: TODAY, sessions: 1, rebirths: [ev] }, 18);
  assertEquals((await rows(pg, "select count, run_best, play_minutes, app_build from public.rebirth_events where player_id = $1 order by count", [A]))
    .map((r) => [r.count, r.run_best, r.play_minutes, r.app_build]), [[1, 712, 540, 18], [2, 712, 540, 18]]);
  await pg.query("update public.players set metrics_excluded = true where id = $1", [B]);
  const days = (await db.rpc("admin_metrics_rebirths", { p_from: TODAY, p_to: TODAY })).data;
  assertEquals(days, [{ day: TODAY, n: 2, players: 1 }]);
  assert((await rows(pg, "select 1 from public.server_log where source = 'metrics'")).length === 0);
});
