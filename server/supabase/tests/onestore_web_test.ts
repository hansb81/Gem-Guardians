// 원스토어 웹 결제(_shared/onestore.ts·onestore_web.ts·iap_verify.ts onestore_web) - 가짜 원스토어·가짜 db, 네트워크 없음.
// 실행: deno test -A server/supabase/tests/onestore_web_test.ts
import { assert, assertEquals } from "jsr:@std/assert@1";
import { iapVerify } from "../functions/_shared/iap_verify.ts";
import { product } from "../functions/_shared/iap.ts";
import { verifyPnsSignature } from "../functions/_shared/onestore.ts";
import { settleWeb } from "../functions/_shared/onestore_web.ts";

const A = "abcdef01-0000-0000-0000-00000000000a";
type R = Record<string, unknown>;

// ---------- PNS 서명 ----------
async function keyPair() {
  const k = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-512" }, true, ["sign", "verify"]);
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", k.publicKey));
  const sign = async (s: string) =>
    btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", k.privateKey, new TextEncoder().encode(s)))));
  return { pub: btoa(String.fromCharCode(...spki)), sign };
}

Deno.test("PNS 서명: signature 뺀 JSON 재직렬화(키 순서·한글·/ 그대로)에 서명 - 원문 공백과 상관없이 통과, 변조·다른 서명은 거절", async () => {
  const { pub, sign } = await keyPair();
  // 2026-12-07 실제 Sandbox PNS(3.2.0D)와 같은 칸 순서.
  const msg = { msgVersion: "3.2.0D", clientId: "0000123", productId: "dia_0", messageType: "SINGLE_PAYMENT_TRANSACTION",
    orderId: "O1", purchaseId: "SANDBOX3000", developerPayload: `dia.0|${A.slice(0, 8)}|i1`, purchaseTimeMillis: 1765000000000,
    purchaseState: "COMPLETED", price: "1200", productPrice: "1200", quantity: 1, priceCountryCode: "KR", priceCurrencyCode: "KRW",
    productName: "다이아 / 60", paymentTypeList: [{ paymentMethod: "DCB", amount: "1200" }], billingKey: "", isTestMdn: true,
    purchaseToken: "SANDBOXT000002671723", environment: "SANDBOX", marketCode: "MKT_ONE" };
  const signature = await sign(JSON.stringify(msg));
  assert(await verifyPnsSignature(JSON.stringify({ ...msg, signature }), pub));
  assert(await verifyPnsSignature(JSON.stringify({ ...msg, signature }, null, 2), pub)); // 원문에 공백이 있어도
  assert(!await verifyPnsSignature(JSON.stringify({ ...msg, price: "9900", signature }), pub)); // 금액 바꿈
  assert(!await verifyPnsSignature(JSON.stringify({ ...msg, signature: await sign("other") }), pub));
  assert(!await verifyPnsSignature(JSON.stringify(msg), pub)); // signature 없음
  assert(!await verifyPnsSignature("not json", pub));
  assert(!await verifyPnsSignature(JSON.stringify({ ...msg, signature: "%%%" }), pub)); // base64 아님
});

Deno.test("PNS 서명: 원문 바이트(공백 포함)에 한 서명은 이제 거절 - 재직렬화 방식 하나만", async () => {
  const { pub, sign } = await keyPair();
  const body = `{"msgVersion": "3.2.0D", "productId": "dia_0", "purchaseState": "COMPLETED", "purchaseToken": "T1"}`;
  const signature = await sign(body);
  assert(!await verifyPnsSignature(body.replace(`"T1"}`, `"T1", "signature": "${signature}"}`), pub));
});

// ---------- iap-verify onestore_web ----------
function fakeDb(had: R | null, record: R) {
  const rpc: unknown[] = [];
  const logs: unknown[] = [];
  const q = {
    select: () => q, eq: () => q, gte: () => q, lte: () => q, is: () => q,
    limit: () => Promise.resolve({ data: [{ id: A }], error: null }),
    maybeSingle: () => Promise.resolve({ data: had, error: null }),
    insert: (b: unknown) => (logs.push(b), Promise.resolve({ error: null })),
  };
  const db = { from: () => q, rpc: (name: string, args: R) => (rpc.push([name, args]), Promise.resolve({ data: record, error: null })) };
  // deno-lint-ignore no-explicit-any
  return { db: db as any, rpc, logs };
}

// 원스토어 가짜: purchase = 조회 응답(없으면 404). 부른 경로를 남긴다.
function fakeOneStore(purchase: R | null) {
  const calls: string[] = [];
  globalThis.fetch = ((url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url));
    calls.push(`${init?.method ?? "GET"} ${u.host} ${u.pathname}`);
    if (u.pathname.endsWith("/oauth/token")) return Promise.resolve(Response.json({ access_token: "t", expires_in: 3600 }));
    if (u.pathname.endsWith("/consume") || u.pathname.endsWith("/acknowledge")) return Promise.resolve(Response.json({ result: { code: "Success" } }));
    if (!purchase) return Promise.resolve(Response.json({ error: { code: "NoSuchData" } }, { status: 404 }));
    return Promise.resolve(Response.json(purchase));
  }) as typeof fetch;
  return calls;
}
const finishes = (calls: string[]) => calls.filter((c) => c.startsWith("POST") && !c.includes("oauth")).map((c) => c.split("/").at(-1));
const realFetch = globalThis.fetch;
Deno.env.set("ONESTORE_WEB_CLIENT_ID", "web-client");
Deno.env.set("ONESTORE_WEB_CLIENT_SECRET", "s");
const verify = (db: unknown, productKey: string, token: string) =>
  iapVerify({ uid: A, body: { store: "onestore_web", productKey, orderId: token }, db: db as never }) as Promise<R>;
const bought = (key: string, extra: R = {}) =>
  ({ purchaseState: 0, consumptionState: 0, acknowledgeState: 0, purchaseId: "P1", developerPayload: `${key}|${A.slice(0, 8)}|i1`, ...extra });

Deno.test("웹 소모성: 조회 -> 기록 -> consume(웹 clientId), txId·bundle", async () => {
  const calls = fakeOneStore(bought("dia.0"));
  try {
    const { db, rpc } = fakeDb(null, { ok: true, txId: "iap:dia.0:TK1", fresh: true });
    const r = await verify(db, "dia.0", "TK1");
    assertEquals(r, { ok: true, txId: "iap:dia.0:TK1", bundle: product("dia.0")!.grant });
    assertEquals(finishes(calls), ["consume"]);
    assert(calls.every((c) => c.includes("oauth") || c.includes("/v7/apps/web-client/")));
    assertEquals((rpc[0] as [string, R])[1].p_store, "onestore_web");
    assertEquals(((rpc[0] as [string, R])[1].p_raw as R)._env, "prod");
  } finally {
    globalThis.fetch = realFetch;
  }
});

Deno.test("웹 비소모성(스타터·4번째 슬롯·광고 제거): acknowledge만, consume 안 함", async () => {
  for (const key of ["pack.starter", "pack.slot4", "pack.adfree"]) {
    const calls = fakeOneStore(bought(key));
    try {
      const { db } = fakeDb(null, { ok: true, txId: `iap:${key}:TK2`, fresh: true });
      assertEquals((await verify(db, key, "TK2")).ok, true);
      assertEquals(finishes(calls), ["acknowledge"], key);
      assert(calls.some((c) => c.includes("/purchases/all/products/")));
    } finally {
      globalThis.fetch = realFetch;
    }
  }
});

Deno.test("웹: 이미 소비된 구매는 다시 consume 안 함, 이미 내 verified 기록이면 원스토어도 안 부름(중복 지급 = 같은 txId)", async () => {
  let calls = fakeOneStore(bought("dia.1", { consumptionState: 1 }));
  try {
    const { db } = fakeDb(null, { ok: true, txId: "iap:dia.1:TK3", fresh: false });
    assertEquals((await verify(db, "dia.1", "TK3")).ok, true);
    assertEquals(finishes(calls), []);
    calls = fakeOneStore(bought("dia.1"));
    const again = fakeDb({ player_id: A, status: "granted", product_key: "dia.1" }, { ok: true });
    assertEquals(await verify(again.db, "dia.1", "TK3"), { ok: true, txId: "iap:dia.1:TK3", bundle: product("dia.1")!.grant });
    assertEquals(calls, []);
    assertEquals(again.rpc.length, 0);
  } finally {
    globalThis.fetch = realFetch;
  }
});

Deno.test("웹: payload 주인이 다르면 invalid로 기록, 소비하지 않음 / 운영에 없으면 검증 서버까지 묻고 _env=test", async () => {
  let calls = fakeOneStore(bought("dia.0", { developerPayload: "dia.0|zzzzzzzz|i1" }));
  try {
    const { db, rpc } = fakeDb(null, { ok: false, reason: "invalid" });
    assertEquals((await verify(db, "dia.0", "TK4")).ok, false);
    assertEquals((rpc[0] as [string, R])[1].p_status, "invalid");
    assertEquals(finishes(calls), []);
    // 운영 404 -> 검증 서버 200
    const hosts: string[] = [];
    globalThis.fetch = ((url: string | URL | Request, init?: RequestInit) => {
      const u = new URL(String(url));
      hosts.push(u.host);
      if (u.pathname.endsWith("/oauth/token")) return Promise.resolve(Response.json({ access_token: "t", expires_in: 3600 }));
      if (init?.method === "POST") return Promise.resolve(Response.json({ result: { code: "Success" } }));
      if (u.host === "iap-apis.onestore.net") return Promise.resolve(Response.json({ error: { code: "NoSuchData" } }, { status: 404 }));
      return Promise.resolve(Response.json(bought("dia.0")));
    }) as typeof fetch;
    const s = fakeDb(null, { ok: true, txId: "iap:dia.0:TK5", fresh: true });
    assertEquals((await verify(s.db, "dia.0", "TK5")).ok, true);
    assertEquals(((s.rpc[0] as [string, R])[1].p_raw as R)._env, "test");
    assertEquals(hosts.at(-1), "sbpp.onestore.net"); // consume도 답한 환경으로
    calls = [];
  } finally {
    globalThis.fetch = realFetch;
  }
});

Deno.test("ONESTORE_WEB_ENV: 웹만 따로 - 안드로이드 ONESTORE_ENV=prod여도 웹은 검증 서버까지, ONESTORE_WEB_ENV=prod면 웹도 운영만", async () => {
  Deno.env.set("ONESTORE_ENV", "prod");
  const hosts: string[] = [];
  globalThis.fetch = ((url: string | URL | Request) => {
    const u = new URL(String(url));
    hosts.push(u.host);
    if (u.pathname.endsWith("/oauth/token")) return Promise.resolve(Response.json({ access_token: "t", expires_in: 3600 }));
    return Promise.resolve(Response.json({ error: { code: "NoSuchData" } }, { status: 404 }));
  }) as typeof fetch;
  try {
    const { db } = fakeDb(null, { ok: false, reason: "invalid" });
    await verify(db, "dia.0", "TK7");
    assert(hosts.includes("sbpp.onestore.net"));
    hosts.length = 0;
    Deno.env.set("ONESTORE_WEB_ENV", "prod");
    await verify(db, "dia.0", "TK8");
    assert(hosts.length > 0 && hosts.every((h) => h === "iap-apis.onestore.net"));
  } finally {
    globalThis.fetch = realFetch;
    Deno.env.delete("ONESTORE_ENV");
    Deno.env.delete("ONESTORE_WEB_ENV");
  }
});

Deno.test("settleWeb: payload로 주인을 못 찾으면 noOwner - 원스토어 조회·소비 없음(3일 뒤 자동 취소 = 환불)", async () => {
  const calls = fakeOneStore(bought("dia.0"));
  try {
    const { db, rpc } = fakeDb(null, { ok: true });
    assertEquals(await settleWeb(db, { productId: "dia_0", purchaseToken: "TK6", developerPayload: "dia.0||i1", _env: "prod" }), "noOwner");
    assertEquals(await settleWeb(db, { productId: "nope", purchaseToken: "TK6" }), "unknownProduct");
    assertEquals([calls.length, rpc.length], [0, 0]);
  } finally {
    globalThis.fetch = realFetch;
  }
});
