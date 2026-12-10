// 원스토어 웹 미지급 복구(_shared/onestore_web.ts recoverWeb·mailUnclaimedWeb, iap_verify claim, 20261212000000_onestore_web_recover.sql).
// 2026-12-10 검증 실패 재현: 결제 직후 앱 강제 종료 -> 기기는 iap-verify를 못 부름 -> 재실행 때 iap-recover(scan)만으로 지급돼야 한다.
// 실행: deno test -A server/supabase/tests/onestore_web_recover_test.ts
import { PGlite } from "npm:@electric-sql/pglite@0.3";
import { assert, assertEquals } from "jsr:@std/assert@1";
import { iapVerify } from "../functions/_shared/iap_verify.ts";
import { product } from "../functions/_shared/iap.ts";
import { mailBundleOf, recoverWeb } from "../functions/_shared/onestore_web.ts";

const A = "abcdef01-0000-0000-0000-00000000000a";
const B = "bbbbbbbb-0000-0000-0000-00000000000b";
type R = Record<string, unknown>;

Deno.env.set("ONESTORE_WEB_CLIENT_ID", "web-client");
Deno.env.set("ONESTORE_WEB_CLIENT_SECRET", "s");
Deno.env.set("ONESTORE_WEB_ENV", "prod"); // 운영 환경 하나만 묻게(목록·조회 호출 수를 세기 쉽게)

// ---------- 메모리 db: purchases(iap_record·iap_claim·iap_granted 흉내) + server_log ----------
function memDb() {
  const rows: R[] = [];
  const logs: R[] = [];
  function from(table: string) {
    const eqs: [string, unknown][] = [];
    let inList: [string, unknown[]] | null = null;
    const match = (r: R) => table === "purchases" && eqs.every(([k, v]) => r[k] === v) && (!inList || inList[1].includes(r[inList[0]]));
    const b = {
      select: () => b,
      eq: (k: string, v: unknown) => (eqs.push([k, v]), b),
      in: (k: string, v: unknown[]) => ((inList = [k, v]), b),
      maybeSingle: () => Promise.resolve({ data: rows.find(match) ?? null, error: null }),
      then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve({ data: rows.filter(match), error: null }).then(ok, bad),
      insert: (x: R) => (logs.push(x), Promise.resolve({ error: null })),
    };
    return b;
  }
  function rpc(name: string, a: R) {
    const find = () => rows.find((r) => r.store === a.p_store && r.order_id === a.p_order_id);
    let data: unknown = null;
    if (name === "iap_record") {
      const p = find();
      if (!p) {
        rows.push({ player_id: a.p_player, store: a.p_store, product_key: a.p_product_key, order_id: a.p_order_id, status: a.p_status,
          tx_id: `iap:${a.p_product_key}:${a.p_order_id}`, claimed_at: null, mailed_at: null });
        data = a.p_status === "verified" ? { ok: true, txId: `iap:${a.p_product_key}:${a.p_order_id}`, fresh: true } : { ok: false, reason: a.p_status };
      } else if (p.player_id !== a.p_player) data = { ok: false, reason: "owner", txId: p.tx_id };
      else data = { ok: p.status === "verified" || p.status === "granted", txId: p.tx_id };
    } else if (name === "iap_claim") {
      const p = rows.find((r) => r.store === a.p_store && r.order_id === a.p_order_id && r.player_id === a.p_player);
      if (p && !p.mailed_at && (p.status === "verified" || p.status === "granted")) (p.claimed_at ??= "now", data = "ok");
      else data = p?.mailed_at ? "mailed" : "notFound";
    }
    return Promise.resolve({ data, error: null });
  }
  // deno-lint-ignore no-explicit-any
  return { db: { from, rpc } as any, rows, logs };
}

// ---------- 가짜 원스토어: unconfirmed = 미확인 목록, buys = 토큰 -> 구매 조회 응답 ----------
function fakeOneStore(unconfirmed: R[], buys: Record<string, R>) {
  const calls: string[] = [];
  globalThis.fetch = ((url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url));
    const tail = u.pathname.split("/").at(-1)!;
    calls.push(`${init?.method ?? "GET"} ${tail}`);
    if (tail === "token") return Promise.resolve(Response.json({ access_token: "t", expires_in: 3600 }));
    if (tail === "unconfirmed-purchases") return Promise.resolve(Response.json({ unconfirmedPurchaseList: unconfirmed }));
    if (tail === "consume" || tail === "acknowledge") return Promise.resolve(Response.json({ result: { code: "Success" } }));
    const buy = buys[decodeURIComponent(tail)];
    return Promise.resolve(buy ? Response.json(buy) : Response.json({ error: { code: "NoSuchData" } }, { status: 404 }));
  }) as typeof fetch;
  return calls;
}
const item = (key: string, token: string, owner: string) =>
  ({ productId: product(key)!.ids!.onestoreWeb, purchaseToken: token, developerPayload: `${key}|${owner.slice(0, 8)}|i1`, purchaseState: 0 });
const buy = (key: string, owner: string) => ({ purchaseState: 0, consumptionState: 0, acknowledgeState: 0, developerPayload: `${key}|${owner.slice(0, 8)}|i1` });
const notLimited = () => Promise.resolve(false);
const deviceVerify = (db: unknown, uid: string, productKey: string, orderId: string) =>
  iapVerify({ uid, body: { store: "onestore_web", productKey, orderId }, db: db as never }, { claim: true }) as Promise<R>;
// 기기 지급 완료(iap-granted -> iap_granted)
const granted = (rows: R[], txId: string) => rows.filter((r) => r.tx_id === txId).forEach((r) => (r.status = "granted"));

Deno.test("iap-verify 없이 원스토어에만 있는 구매: 시작 시 iap-recover(scan)가 확인·기록·consume하고 목록으로 내려준다 -> 기기 지급", async () => {
  const { db, rows } = memDb();
  const calls = fakeOneStore([item("dia.0", "T1", A)], { T1: buy("dia.0", A) });
  const r = await recoverWeb(db, A, { scan: true }, notLimited);
  assertEquals(r, { ok: true, purchases: [{ productKey: "dia.0", orderId: "T1" }], scanned: 1 });
  assertEquals(rows.map((x) => [x.order_id, x.status, x.player_id]), [["T1", "verified", A]]);
  assert(calls.includes("POST consume"));
  // 기기: 목록의 주문으로 iap-verify(claim) -> ok + txId -> 지급
  assertEquals(await deviceVerify(db, A, "dia.0", "T1"), { ok: true, txId: "iap:dia.0:T1", bundle: product("dia.0")!.grant });
  assert(rows[0].claimed_at);
});

Deno.test("중복 지급 없음: 지급 뒤(granted) 다시 복구해도 소모성은 목록에 없고, 같은 주문의 verify는 같은 txId(기기 grantedTx가 막음)", async () => {
  const { db, rows } = memDb();
  fakeOneStore([item("dia.1", "T2", A)], { T2: buy("dia.1", A) });
  await recoverWeb(db, A, { scan: true }, notLimited);
  const v = await deviceVerify(db, A, "dia.1", "T2");
  granted(rows, v.txId as string);
  // 원스토어 목록에 아직 남아 있어도(소비 반영 지연) 다시 기록·지급 목록에 안 나온다
  const again = await recoverWeb(db, A, { scan: true }, notLimited);
  assertEquals(again.purchases, []);
  assertEquals(rows.length, 1);
  assertEquals((await deviceVerify(db, A, "dia.1", "T2")).txId, v.txId);
});

Deno.test("주인이 다르면 지급 안 됨: 남의 payload는 scan이 건드리지 않고, 남의 주문으로 iap-verify하면 owner", async () => {
  const { db, rows } = memDb();
  const calls = fakeOneStore([item("dia.0", "TB", B)], { TB: buy("dia.0", B) });
  const r = await recoverWeb(db, A, { scan: true }, notLimited);
  assertEquals(r, { ok: true, purchases: [], scanned: 0 });
  assertEquals(rows.length, 0);
  assert(!calls.includes("POST consume")); // B 것은 소비하지 않는다(B가 받거나 3일 뒤 자동 취소)
  await recoverWeb(db, B, { scan: true }, notLimited);
  assertEquals((await deviceVerify(db, A, "dia.0", "TB")).reason, "owner");
});

Deno.test("비소모성(스타터 팩)은 acknowledge만, consume 안 함 / 보유 중이면 granted여도 복원 목록에 계속", async () => {
  const { db, rows } = memDb();
  const calls = fakeOneStore([item("pack.starter", "TS", A)], { TS: buy("pack.starter", A) });
  const r = await recoverWeb(db, A, { scan: true }, notLimited);
  assertEquals(r.purchases, [{ productKey: "pack.starter", orderId: "TS" }]);
  assert(calls.includes("POST acknowledge"));
  assert(!calls.includes("POST consume"));
  granted(rows, "iap:pack.starter:TS");
  assertEquals((await recoverWeb(db, A, {}, notLimited)).purchases, [{ productKey: "pack.starter", orderId: "TS" }]);
});

Deno.test("scan 한도: 분당 한도를 넘으면 원스토어를 안 부르고 DB 목록만, 버튼(force)은 한도와 상관없이 scan", async () => {
  const { db } = memDb();
  const calls = fakeOneStore([item("dia.0", "T3", A)], { T3: buy("dia.0", A) });
  const limited = () => Promise.resolve(true);
  assertEquals(await recoverWeb(db, A, { scan: true }, limited), { ok: true, purchases: [], scanned: 0 });
  assertEquals(calls.length, 0);
  assertEquals((await recoverWeb(db, A, { scan: true, force: true }, limited)).purchases, [{ productKey: "dia.0", orderId: "T3" }]);
});

Deno.test("우편 대상은 다이아 묶음만(첫 구매 2배·패스·1회 팩은 기기 저장에만 있어 서버가 같게 못 준다)", () => {
  assertEquals(mailBundleOf("dia.0"), product("dia.0")!.grant);
  assertEquals(mailBundleOf("pack.weekly"), null);
  assertEquals(mailBundleOf("pack.starter"), null);
});

// ---------- 우편과 기기 지급 중 한쪽만(실제 마이그레이션, PGlite) ----------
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
async function setup() {
  const pg = new PGlite();
  await pg.exec(STUB);
  const files = [...Deno.readDirSync(dir)].map((f) => f.name).filter((n) => n.endsWith(".sql")).sort();
  for (const f of files) await pg.exec(await Deno.readTextFile(new URL(f, dir)));
  await pg.query("insert into auth.users values ($1)", [A]);
  await pg.query("insert into public.players (id, platform) values ($1, 'onestore-web')", [A]);
  return pg;
}
const record = (pg: PGlite, order: string, ago: string) => pg.query(
  `insert into public.purchases (player_id, store, product_key, order_id, status, tx_id, verified_at)
   values ($1, 'onestore_web', 'dia.0', $2, 'verified', 'iap:dia.0:' || $2, now() - $3::interval) returning id`, [A, order, ago]);
const idOf = async (pg: PGlite, order: string) => (await pg.query<{ id: number }>("select id from public.purchases where order_id = $1", [order])).rows[0].id;
const mailOne = async (pg: PGlite, order: string) =>
  (await pg.query<{ r: boolean }>("select public.onestore_web_mail_one($1, '30 minutes', $2::jsonb) r", [await idOf(pg, order), JSON.stringify({ diamonds: 60 })])).rows[0].r;
const claim = async (pg: PGlite, order: string) =>
  (await pg.query<{ r: string }>("select public.iap_claim($1, 'onestore_web', $2) r", [A, order])).rows[0].r;
const mailCount = async (pg: PGlite) => (await pg.query<{ n: number }>("select count(*)::int n from public.mail where player_id = $1", [A])).rows[0].n;

Deno.test("우편: verified 30분 넘게 기기가 claim 안 함 -> 우편 1통(한 번만) + granted, 그 뒤 기기 claim은 mailed(지급 안 함)", async () => {
  const pg = await setup();
  await record(pg, "LATE", "31 minutes");
  assert(await mailOne(pg, "LATE"));
  assert(!await mailOne(pg, "LATE")); // 다시 돌아도 한 통
  assertEquals(await mailCount(pg), 1);
  assertEquals(await claim(pg, "LATE"), "mailed");
  const row = (await pg.query<R>("select status, mailed_at is not null m from public.purchases where order_id = 'LATE'")).rows[0];
  assertEquals([row.status, row.m], ["granted", true]);
});

Deno.test("우편: 기기가 먼저 claim했거나 30분 전이면 우편 없음, 남의 주문 claim은 notFound", async () => {
  const pg = await setup();
  await record(pg, "TOOK", "40 minutes");
  await record(pg, "FRESH", "5 minutes");
  assertEquals(await claim(pg, "TOOK"), "ok");
  assertEquals(await claim(pg, "TOOK"), "ok"); // 다시 복구해도 ok(지급 중복은 기기 txId가 막는다)
  assert(!await mailOne(pg, "TOOK"));
  assert(!await mailOne(pg, "FRESH"));
  assertEquals(await mailCount(pg), 0);
  assertEquals((await pg.query<{ r: string }>("select public.iap_claim($1, 'onestore_web', 'TOOK') r", [B])).rows[0].r, "notFound");
});
