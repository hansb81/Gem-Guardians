// 원스토어 웹 보상형 광고(_shared/onestore_ads.ts, 20261210000000_onestore_ads.sql). 서명은 순수 함수, 상태 전이는 PGlite.
// 실행: deno test -A server/supabase/tests/onestore_ads_test.ts
import { PGlite } from "npm:@electric-sql/pglite@0.3";
import { assert, assertEquals } from "jsr:@std/assert@1";
import { adBundleOf, freeItemOf, verifyAdCallback } from "../functions/_shared/onestore_ads.ts";
import CFG from "../functions/_shared/onestore_ads.json" with { type: "json" };

const KEY = "Ab-9_key0123";
const NOW = 1765100000000;
const enc = (s: string) => new TextEncoder().encode(s);
async function hmacHex(key: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", enc(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, enc(msg)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const headers = (h: Record<string, string>) => new Headers(h);

// ---------- 콜백 서명 ----------
Deno.test("콜백 서명: 원문 바이트 그대로(공백·키 순서 포함) HMAC이면 통과, 같은 내용을 다시 직렬화한 본문은 거절", async () => {
  const raw = `{ "status" : "SUCCESS", "requestId":"r-1" }`; // 원스토어가 보낸 원문(공백 그대로)
  const ts = String(NOW);
  const sig = await hmacHex(KEY, `${ts}\n${raw}`);
  assertEquals(await verifyAdCallback(headers({ "x-API-KEY": KEY, "x-TIMESTAMP": ts, "x-SIGNATURE": sig }), enc(raw), KEY, NOW), null);
  assertEquals(await verifyAdCallback(headers({ "x-API-KEY": KEY, "x-TIMESTAMP": ts, "x-SIGNATURE": sig.toUpperCase() }), enc(raw), KEY, NOW), null);
  const reser = JSON.stringify(JSON.parse(raw));
  assertEquals(await verifyAdCallback(headers({ "x-API-KEY": KEY, "x-TIMESTAMP": ts, "x-SIGNATURE": sig }), enc(reser), KEY, NOW), "signature");
  assertEquals(await verifyAdCallback(headers({ "x-API-KEY": KEY, "x-TIMESTAMP": ts, "x-SIGNATURE": sig }), enc(raw.replace("r-1", "r-2")), KEY, NOW), "signature");
});

Deno.test("콜백 서명: 시간 창 ±5분(밀리초·초 둘 다), 잘못된 키·키 없음·서버 키 없음은 거절", async () => {
  const raw = `{"requestId":"r-1","status":"SUCCESS"}`;
  const at = async (tsMs: number, unit: "ms" | "s" = "ms") => {
    const ts = unit === "ms" ? String(tsMs) : String(Math.floor(tsMs / 1000));
    return verifyAdCallback(headers({ "x-API-KEY": KEY, "x-TIMESTAMP": ts, "x-SIGNATURE": await hmacHex(KEY, `${ts}\n${raw}`) }), enc(raw), KEY, NOW);
  };
  assertEquals(await at(NOW - 4 * 60e3), null);
  assertEquals(await at(NOW + 4 * 60e3, "s"), null);
  assertEquals(await at(NOW - 6 * 60e3), "timestamp");
  assertEquals(await at(NOW + 6 * 60e3), "timestamp");
  const ts = String(NOW);
  const sig = await hmacHex(KEY, `${ts}\n${raw}`);
  assertEquals(await verifyAdCallback(headers({ "x-API-KEY": "other", "x-TIMESTAMP": ts, "x-SIGNATURE": sig }), enc(raw), KEY, NOW), "apiKey");
  assertEquals(await verifyAdCallback(headers({ "x-TIMESTAMP": ts, "x-SIGNATURE": sig }), enc(raw), KEY, NOW), "apiKey");
  assertEquals(await verifyAdCallback(headers({ "x-API-KEY": "", "x-TIMESTAMP": ts, "x-SIGNATURE": sig }), enc(raw), "", NOW), "apiKey");
  // 키는 맞는데 서명을 다른 키로
  const other = await hmacHex("wrong-key", `${ts}\n${raw}`);
  assertEquals(await verifyAdCallback(headers({ "x-API-KEY": KEY, "x-TIMESTAMP": ts, "x-SIGNATURE": other }), enc(raw), KEY, NOW), "signature");
  assertEquals(await verifyAdCallback(headers({ "x-API-KEY": KEY, "x-TIMESTAMP": "abc", "x-SIGNATURE": sig }), enc(raw), KEY, NOW), "timestamp");
});

Deno.test("오늘의 무료 아이템 = 클라이언트 freeItemOf와 같은 순환, shop만 서버 bundle", () => {
  const days = Math.round(Date.parse("2026-12-07") / 86400e3);
  assertEquals(freeItemOf("2026-12-07"), CFG.free.items[days % CFG.free.items.length]);
  assertEquals(freeItemOf("2026-12-08"), CFG.free.items[(days + 1) % CFG.free.items.length]);
  assertEquals(adBundleOf("shop", Date.parse("2026-12-07T03:00:00Z")), { items: { [freeItemOf("2026-12-07")]: CFG.free.count } });
  assertEquals([adBundleOf("revive"), adBundleOf("mine")], [null, null]);
});

// ---------- 상태 전이(PGlite) ----------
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
type R = Record<string, unknown>;

async function setup() {
  const pg = new PGlite();
  await pg.exec(STUB);
  const files = [...Deno.readDirSync(dir)].map((f) => f.name).filter((n) => n.endsWith(".sql")).sort();
  for (const f of files) await pg.exec(await Deno.readTextFile(new URL(f, dir)));
  for (const id of [A, B]) {
    await pg.query("insert into auth.users values ($1)", [id]);
    await pg.query("insert into public.players (id, platform) values ($1, 'onestore-web')", [id]);
  }
  return pg;
}
const request = (pg: PGlite, id: string, player: string, kind: string, bundle: unknown) => pg.query(
  `insert into public.ad_views (transaction_id, request_id, player_id, placement, kind, status, bundle) values ('os:' || $1, $1, $2, $3, $3, 'pending', $4::jsonb)`,
  [id, player, kind, bundle === null ? null : JSON.stringify(bundle)]);
// onestore-ad-callback과 같은 update(pending만).
const confirm = async (pg: PGlite, id: string, ago = "0 seconds") =>
  (await pg.query(`update public.ad_views set status = 'confirmed', confirmed_at = now() - $2::interval where request_id = $1 and status = 'pending'`, [id, ago])).affectedRows;
const claim = async (pg: PGlite, player: string, id: string) =>
  (await pg.query<{ r: R }>("select public.onestore_ad_claim($1, $2) r", [player, id])).rows[0].r;
const mailDue = async (pg: PGlite) => (await pg.query<{ n: number }>("select public.onestore_ad_mail_due() n")).rows[0].n;
const mails = async (pg: PGlite, player: string) =>
  (await pg.query<R>("select bundle from public.mail where player_id = $1", [player])).rows.map((r) => r.bundle);
const BUNDLE = { items: { hammer: 1 } };

Deno.test("콜백 전엔 notYet, 확인 뒤 한 번만 claimed(txId·bundle), 두 번째·남의 요청은 거절", async () => {
  const pg = await setup();
  await request(pg, "r1", A, "shop", BUNDLE);
  assertEquals(await claim(pg, A, "r1"), { ok: false, reason: "notYet" });
  assertEquals(await confirm(pg, "r1"), 1);
  assertEquals(await claim(pg, B, "r1"), { ok: false, reason: "notFound" });
  assertEquals(await claim(pg, A, "r1"), { ok: true, txId: "ad:os:r1", kind: "shop", bundle: BUNDLE });
  assertEquals(await claim(pg, A, "r1"), { ok: false, reason: "already" });
  assertEquals(await claim(pg, A, "nope"), { ok: false, reason: "notFound" });
});

Deno.test("중복 콜백: 두 번째는 바꾸는 줄 없음(이미 confirmed·claimed) - 상태·시각 그대로", async () => {
  const pg = await setup();
  await request(pg, "r2", A, "shop", BUNDLE);
  assertEquals(await confirm(pg, "r2"), 1);
  assertEquals(await confirm(pg, "r2"), 0);
  await claim(pg, A, "r2");
  assertEquals(await confirm(pg, "r2"), 0);
  assertEquals((await pg.query<R>("select status from public.ad_views where request_id = 'r2'")).rows[0].status, "claimed");
});

Deno.test("폴링 시간 초과: 확인 2분 지나도 안 받아 가면 우편 1통(한 번만), 그 뒤 기기 claim은 already / 받아 간 것·2분 전·bundle 없는 것은 우편 없음", async () => {
  const pg = await setup();
  await request(pg, "late", A, "shop", BUNDLE);
  await request(pg, "fresh", A, "shop", BUNDLE);
  await request(pg, "took", A, "shop", BUNDLE);
  await request(pg, "rev", A, "revive", null);
  await confirm(pg, "late", "3 minutes");
  await confirm(pg, "fresh", "30 seconds");
  await confirm(pg, "took", "3 minutes");
  await confirm(pg, "rev", "3 minutes");
  await claim(pg, A, "took");
  assertEquals(await mailDue(pg), 1);
  assertEquals(await mails(pg, A), [BUNDLE]);
  assertEquals(await mailDue(pg), 0); // 다시 돌아도 한 통
  assertEquals(await claim(pg, A, "late"), { ok: false, reason: "already" }); // 우편으로 갔으니 기기 지급 없음
  assertEquals((await claim(pg, A, "fresh")).ok, true); // 2분 안 - 기기가 받음
  assert((await pg.query<R>("select status from public.ad_views where request_id = 'rev'")).rows[0].status === "confirmed");
});
