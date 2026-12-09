// 지표 묶음(docs/metrics.md §2, §3): hello·save-put body.metrics 검사 -> SQL metrics_put.
// 실패해도 본 처리는 계속(server_log만). 이상한 묶음은 통째로 버린다(옛 앱은 metrics 없음 = 아무것도 안 함).
import { kstDate } from "./kst.ts";
import { must } from "./result.ts";

// deno-lint-ignore no-explicit-any
type Db = any;
export type Metrics = {
  day: string; sessions: number; playSec: number; clears: number; fails: number; ads: number; bestFloor: number;
  missions: number; dChest: boolean;
  floors: Record<string, [number, number]> | null; tutorial: "done" | "skipped" | null; errors: { message: string; stack: string | null }[];
  rebirths: Rebirth[]; // 환생 이벤트(docs/rebirth.md 8장) - 옛 앱·환생 없는 날 = []
};
type Rebirth = { count: number; runBest: number; stones: number; playMinutes: number };

// 숫자 상한: 하루 합계로 말이 되는 범위.
const MAX = { sessions: 1000, playSec: 86400, clears: 10000, fails: 10000, ads: 1000, bestFloor: 10000, missions: 4 } as const;
const MAX_FLOOR_KEYS = 200;
const MAX_ERRORS = 5, MSG_LEN = 300, STACK_LEN = 800;
const MAX_REBIRTHS = 20; // 하루 묶음에 실을 환생 이벤트 수(기기 src/game/metrics.js와 같음)
const REBIRTH_MAX = { count: 1e6, runBest: 1e6, stones: 1e9, playMinutes: 1e6 } as const;
const int = (v: unknown, max: number) => Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= max;

// 검사한 묶음, 또는 null(없음·이상한 값·오늘/어제(KST)가 아닌 day).
export function metricsOf(m: unknown, now = Date.now()): Metrics | null {
  if (!m || typeof m !== "object" || Array.isArray(m)) return null;
  const o = m as Record<string, unknown>;
  if (o.day !== kstDate(now) && o.day !== kstDate(now - 86400e3)) return null;
  const out = { day: o.day as string } as Metrics;
  for (const k of Object.keys(MAX) as (keyof typeof MAX)[]) {
    const v = o[k] ?? 0;
    if (!int(v, MAX[k])) return null;
    out[k] = v as number;
  }
  if (o.dChest != null && typeof o.dChest !== "boolean") return null;
  out.dChest = (o.dChest ?? false) as boolean;
  out.floors = null;
  if (o.floors != null) {
    if (typeof o.floors !== "object" || Array.isArray(o.floors)) return null;
    const ent = Object.entries(o.floors as Record<string, unknown>);
    if (ent.length > MAX_FLOOR_KEYS) return null;
    for (const [k, v] of ent) {
      if (!/^[1-9]\d{0,4}$/.test(k) || Number(k) > 10000) return null;
      if (!Array.isArray(v) || v.length !== 2 || !int(v[0], 1000) || !int(v[1], 1000)) return null;
    }
    if (ent.length) out.floors = Object.fromEntries(ent) as Metrics["floors"];
  }
  if (o.tutorial != null && o.tutorial !== "done" && o.tutorial !== "skipped") return null;
  out.tutorial = (o.tutorial ?? null) as Metrics["tutorial"];
  if (o.errors != null && !Array.isArray(o.errors)) return null;
  out.errors = [];
  for (const e of ((o.errors ?? []) as unknown[]).slice(0, MAX_ERRORS)) {
    const x = e as { message?: unknown; stack?: unknown } | null;
    if (!x || typeof x.message !== "string" || !x.message || (x.stack != null && typeof x.stack !== "string")) return null;
    out.errors.push({ message: x.message.slice(0, MSG_LEN), stack: x.stack ? (x.stack as string).slice(0, STACK_LEN) : null });
  }
  if (o.rebirths != null && (!Array.isArray(o.rebirths) || o.rebirths.length > MAX_REBIRTHS)) return null;
  out.rebirths = [];
  for (const e of (o.rebirths ?? []) as unknown[]) {
    const x = (e ?? {}) as Record<string, unknown>;
    if (!(Object.keys(REBIRTH_MAX) as (keyof typeof REBIRTH_MAX)[]).every((k) => int(x[k], REBIRTH_MAX[k])) || (x.count as number) < 1) return null;
    out.rebirths.push({ count: x.count as number, runBest: x.runBest as number, stones: x.stones as number, playMinutes: x.playMinutes as number });
  }
  return out;
}

// hello·save-put에서 부른다. 던지지 않는다. SQL 호출은 최대 한 번(환생 이벤트가 있으면 metrics_rebirths 한 번 더).
// visit(hello) = 묶음과 상관없이 오늘 접속도 기록(p_visit - 오늘 줄 sessions=1, 이미 있으면 그대로). 묶음은 그다음 GREATEST.
export async function metricsPut(db: Db, uid: string, raw: unknown, appBuild: number, { visit = false, now = Date.now() } = {}) {
  if (raw == null && !visit) return;
  try {
    const m = raw == null ? null : metricsOf(raw, now);
    if (m || visit) must(await db.rpc("metrics_put", { p_player: uid, p_build: appBuild, p_metrics: m, p_visit: visit }));
    if (m?.rebirths.length) {
      must(await db.rpc("metrics_rebirths", { p_player: uid, p_build: appBuild, p_day: m.day, p_events: m.rebirths }));
    }
  } catch (e) {
    try {
      await db.from("server_log").insert({ source: "metrics", level: "error", body: { uid, msg: String(e) } });
    } catch { /* 로그 실패도 본 처리를 막지 않는다 */ }
  }
}
