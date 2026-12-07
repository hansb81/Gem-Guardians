// 원스토어 웹 playerId로 계정 잇기(20261208000000_onestore_web.sql) - toss_restore_test와 같은 PGlite 방식.
import { PGlite } from "npm:@electric-sql/pglite@0.3";
import { assertEquals } from "jsr:@std/assert@1";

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
const O = "00000000-0000-0000-0000-00000000000a"; // 옛 계정(진행 있음, playerId 연결됨)
const N = "00000000-0000-0000-0000-00000000000b"; // 로컬 데이터를 지우고 다시 연 새 익명 계정
const P = "os-player-1";

async function setup() {
  const pg = new PGlite();
  await pg.exec(STUB);
  const files = [...Deno.readDirSync(dir)].map((f) => f.name).filter((n) => n.endsWith(".sql")).sort();
  for (const f of files) await pg.exec(await Deno.readTextFile(new URL(f, dir)));
  for (const id of [O, N]) {
    await pg.query("insert into auth.users values ($1)", [id]);
    await pg.query("insert into public.players (id, platform) values ($1, 'onestore-web')", [id]);
  }
  await pg.query("update public.players set nickname = '수호자' where id = $1", [O]);
  await pg.query(`insert into public.saves (player_id, data, save_version, rev, summary) values ($1, '{"floor":40}', 3, 12, '{}')`, [O]);
  return pg;
}
type R = Record<string, unknown>;
const restore = async (pg: PGlite, to: string, id: string) =>
  ((await pg.query<{ r: R }>("select public.onestore_restore($1, $2) r", [to, id])).rows[0].r);
const val = async (pg: PGlite, sql: string, args: unknown[]) => (await pg.query<R>(sql, args)).rows[0] ?? null;

Deno.test("처음 보는 playerId는 이 계정에 연결만(none), 같은 값 다시 와도 그대로", async () => {
  const pg = await setup();
  assertEquals(await restore(pg, O, P), { ok: false, reason: "none" });
  assertEquals(await restore(pg, O, P), { ok: false, reason: "none" });
  assertEquals((await val(pg, "select onestore_player_id p from public.players where id = $1", [O]))?.p, P);
  assertEquals(await restore(pg, O, ""), { ok: false, reason: "noKey" });
});

Deno.test("새 계정 N이 같은 playerId로 오면 O의 save·닉네임을 옮기고 연결도 N으로, O는 삭제 표시", async () => {
  const pg = await setup();
  await restore(pg, O, P);
  assertEquals(await restore(pg, N, P), { ok: true, from: O });
  assertEquals((await val(pg, "select rev from public.saves where player_id = $1", [N]))?.rev, 12);
  assertEquals(await val(pg, "select nickname, onestore_player_id p from public.players where id = $1", [N]), { nickname: "수호자", p: P });
  assertEquals(await val(pg, "select onestore_player_id p, deleted_at is not null d from public.players where id = $1", [O]), { p: null, d: true });
  assertEquals((await val(pg, "select keep from public.player_merges where from_player = $1", [O]))?.keep, "onestore-web");
});

Deno.test("N에 이미 진행이 있으면 notFresh - 연결은 O에 남는다", async () => {
  const pg = await setup();
  await restore(pg, O, P);
  await pg.query(`insert into public.saves (player_id, data, save_version, rev, summary) values ($1, '{}', 3, 1, '{}')`, [N]);
  assertEquals(await restore(pg, N, P), { ok: false, reason: "notFresh" });
  assertEquals((await val(pg, "select onestore_player_id p from public.players where id = $1", [O]))?.p, P);
});

Deno.test("계정 삭제(me_delete)하면 playerId가 풀려 새 계정에 다시 연결된다", async () => {
  const pg = await setup();
  await restore(pg, O, P);
  await pg.query("select public.me_delete($1)", [O]);
  assertEquals((await val(pg, "select onestore_player_id p from public.players where id = $1", [O]))?.p, null);
  assertEquals(await restore(pg, N, P), { ok: false, reason: "none" });
  assertEquals((await val(pg, "select onestore_player_id p from public.players where id = $1", [N]))?.p, P);
});
