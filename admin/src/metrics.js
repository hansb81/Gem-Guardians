// 지표 탭(docs/metrics.md §5): 카드, 코호트 잔존 + 홍보 메모, 깔때기, 그만둔 층, 층 실패율, 오류 상위 20, CSV, 저장 공간.
// 차트 라이브러리 없이 막대는 CSS 폭. 숫자는 밤 정리(metrics_nightly, 04:10 KST) 기준 - 오늘 것은 내일 보인다.
import { call, isOwner, write } from './api.js';
import { h, kst, kstDate, num, reasonText, table, writeButton } from './ui.js';

const PLATFORMS = [['all', '전체'], ['android', 'Google Play'], ['onestore', '원스토어'], ['web', '웹'], ['toss', '토스']];
const DAYS = ['d1', 'd3', 'd7', 'd14', 'd30'];
const FUNNEL_FLOORS = [1, 5, 10, 20, 30, 50, 100];
const FAIL_RED = 0.6;
const FREE_DB_BYTES = 500 * 1024 * 1024; // Supabase 무료 DB 한도

const state = { from: kstDate(Date.now() - 30 * 86400e3), to: kstDate(), platform: 'all' };

const pct = (n, d) => (d ? `${Math.round((n * 100) / d)}%` : '-');
const mmss = (s) => (s == null ? '-' : `${Math.floor(s / 60)}분 ${String(Math.round(s % 60)).padStart(2, '0')}초`);
const bytes = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)}MB` : `${Math.ceil(b / 1024)}KB`);
// 막대: 0~1 비율을 CSS 폭으로.
const bar = (ratio, label, cls = '') => h('div.bar', h('div.bar-fill', { class: cls, style: `width:${Math.max(0, Math.min(1, ratio)) * 100}%` }), h('span', label));
const card = (k, v, sub = '') => h('div.card', h('div.k', k), h('div.v', v), sub && h('div.muted', sub));

export async function render(root) {
  const [r, z, rb] = await Promise.all([
    call('metrics.summary', { from: state.from, to: state.to, platform: state.platform }),
    call('metrics.sizes'),
    call('metrics.rebirths', { from: kstDate(Date.now() - 14 * 86400e3), to: kstDate() }),
  ]);
  if (!r.ok) return root.replaceChildren(h('div.red', reasonText(r)));
  draw(root, { ...r, rebirths: rb.ok ? rb.days : null }, z.ok ? z : null, () => render(root));
}

// 그리기만(가짜 데이터로 스크린샷을 찍을 때 바로 부른다).
export function draw(root, r, sizes, reload = () => {}) {
  root.replaceChildren(
    h('h1', '지표 ', h('span.muted', `카드는 어제(${r.cards?.day ?? '-'}) 기준 · 밤 정리 04:10 KST`)),
    filters(reload),
    cards(r.cards),
    rebirthLine(r.rebirths),
    h('h2', '설치와 잔존 ', h('span.muted', '설치일별 · 아직 안 지난 칸은 비움'), ' ', csvButton('코호트 CSV', `cohort_${state.from}_${state.to}.csv`, cohortCsv(r.cohorts))),
    cohortTable(r.cohorts, reload),
    h('div.cols2',
      h('div', h('h2', '깔때기 ', h('span.muted', '선택한 설치 기간')), funnel(r.funnel)),
      h('div', h('h2', '어디서 그만두나 ', h('span.muted', '7일 이상 안 들어온 사람의 마지막 최고 층')), quitBars(r.quitFloors))),
    h('h2', '층별 실패율 ', h('span.muted', `최근 4주 · 전체 마켓 · ${FAIL_RED * 100}% 넘으면 빨간색 · 밤 정리에서 8일 지난 것부터 들어옴`), ' ',
      csvButton('층 CSV', `floors_${kstDate()}.csv`, floorCsv(r.floorFails))),
    floorTable(r.floorFails),
    h('h2', '오류 상위 20 ', h('span.muted', '"새" = 가장 최근 빌드에서 처음 나온 오류')),
    errorTable(r.errors),
    h('h2', '저장 공간'),
    h('div', storage(sizes)), // replaceChildren는 배열을 못 받는다
  );
}

function filters(reload) {
  const sel = h('select', { onchange: (e) => ((state.platform = e.target.value), reload()) },
    PLATFORMS.map(([v, l]) => h('option', { value: v, selected: v === state.platform }, l)));
  const date = (k) => Object.assign(h('input', { type: 'date', onchange: (e) => e.target.value && ((state[k] = e.target.value), reload()) }), { value: state[k] });
  const last = (n) => h('button', { onclick: () => ((state.from = kstDate(Date.now() - n * 86400e3)), (state.to = kstDate()), reload()) }, `최근 ${n}일`);
  return h('div.row', { style: 'margin-bottom:12px' }, h('label', '마켓 ', sel), h('label', '설치 기간 ', date('from'), ' ~ ', date('to')), last(30), last(90));
}

function cards(c) {
  if (!c) return '';
  const ret = (x, label) => card(label, x?.installs ? pct(x.n ?? 0, x.installs) : '-', x?.installs ? `${num(x.n ?? 0)} / ${num(x.installs)}명` : '코호트 없음');
  return h('div.grid', card('어제 DAU', num(c.dau)), card('어제 신규', num(c.new)), card('평균 플레이 시간', mmss(c.playSecAvg)),
    ret(c.d1, 'D1 (그제 설치)'), ret(c.d7, 'D7 (8일 전 설치)'));
}

// 하루 환생 수 한 줄(최근 14일, 이벤트 KST 날짜 - 전체 마켓, 기간 필터와 무관). 0인 날은 안 보인다.
function rebirthLine(days) {
  if (days == null) return '';
  const text = days.length ? days.map((d) => `${d.day.slice(5)} ${num(d.n)}회(${num(d.players)}명)`).join(' · ') : '없음';
  return h('p', h('b', '하루 환생 수 '), h('span.muted', '최근 14일 · '), text);
}

function cohortTable(rows, reload) {
  const owner = isOwner();
  const cols = [
    { key: 'day', label: '설치일' }, { key: 'installs', label: '설치', num: true, fmt: num },
    ...DAYS.map((k) => ({ key: k, label: k.toUpperCase(), num: true, sort: (row) => (row[k] == null ? null : row[k] / (row.installs || 1)),
      fmt: (v, row) => (v == null ? '' : h('span', { title: `${num(v)}명` }, pct(v, row.installs))) })),
    { key: 'note', label: '홍보 메모', fmt: (v, row) => h('span', v ?? '', owner && ' ', owner && noteButton(row.day, v, reload)) },
  ];
  return table(cols, rows, { empty: '코호트 없음(밤 정리 전이거나 기간에 설치 없음)' });
}

function noteButton(day, text, reload) {
  const input = h('input', { maxLength: 200, style: 'width:100%', placeholder: '예: 스레드 영상 (비우면 지움)' });
  return writeButton(text ? '수정' : '메모', {
    cls: 'link',
    confirm: () => {
      input.value = text ?? '';
      return { title: `${day} 홍보 메모`, lines: ['이 날짜 옆에 보입니다'], extra: { el: input }, reason: '홍보 메모', okLabel: '저장' };
    },
    send: (reason) => write('metrics.note.set', { day, text: input.value.trim() }, reason),
    okText: '메모 저장됨',
    then: reload,
  });
}

function funnel(f) {
  if (!f?.installs) return h('div.muted.panel', '기간에 설치 없음');
  const rows = [
    ['설치', f.installs],
    ['튜토리얼 끝', f.tutorial, `건너뛰기 ${pct(f.tutorialSkipped, f.tutorial)}`],
    ...FUNNEL_FLOORS.map((fl) => [`${fl}층 도달`, f.floors?.[fl] ?? 0]),
  ];
  return h('div.panel', rows.map(([label, n, extra]) =>
    h('div.barrow', h('div.barlabel', label), bar(n / f.installs, `${num(n)}명 (${pct(n, f.installs)})${extra ? ` · ${extra}` : ''}`))));
}

function quitBars(rows) {
  if (!rows?.length) return h('div.muted.panel', '없음');
  const max = Math.max(...rows.map((x) => x.n));
  const total = rows.reduce((a, x) => a + x.n, 0);
  return h('div.panel.scrollbox', rows.map((x) =>
    h('div.barrow', h('div.barlabel', `${x.floor}층`), bar(x.n / max, `${num(x.n)}명 (${pct(x.n, total)})`))));
}

function floorTable(rows) {
  return table([
    { key: 'floor', label: '층', num: true }, { key: 'clears', label: '클리어', num: true, fmt: num }, { key: 'fails', label: '막힘', num: true, fmt: num },
    { key: 'rate', label: '실패율', num: true, fmt: (v) => (v == null ? '' : h('span', { class: v > FAIL_RED ? 'red' : '' }, `${Math.round(v * 100)}%`)) },
    { key: 'players', label: '플레이어·일', num: true, fmt: num },
  ], rows, { empty: '아직 없음(층 기록은 8일 뒤 밤 정리에서 들어옴)' });
}

function errorTable(rows) {
  const newest = Math.max(0, ...(rows ?? []).map((e) => e.app_build ?? 0));
  return table([
    { key: 'count', label: '횟수', num: true, fmt: num },
    { key: 'message', label: '메시지', fmt: (v, e) => h('span', newest && e.first_build === newest ? h('span.tag-new', '새') : '', ' ', v,
      e.stack ? h('details', h('summary.muted', '스택'), h('pre', e.stack)) : '') },
    { key: 'first_build', label: '첫 빌드', num: true }, { key: 'app_build', label: '마지막 빌드', num: true }, { key: 'platform', label: '마켓' },
    { key: 'last_at', label: '마지막 발생', fmt: kst },
  ], rows, { empty: '오류 없음' });
}

function storage(z) {
  if (!z) return h('div.muted', '크기를 못 읽었어요');
  const max = Math.max(1, ...z.tables.map((t) => t.bytes));
  return [
    h('div.grid', card('DB 전체', bytes(z.db), `무료 한도 500MB의 ${((z.db * 100) / FREE_DB_BYTES).toFixed(1)}%`)),
    h('div.panel.scrollbox', { style: 'margin-top:10px' }, z.tables.map((t) =>
      h('div.barrow', h('div.barlabel', t.table), bar(t.bytes / max, bytes(t.bytes))))),
  ];
}

// ---------- CSV ----------
const csvCell = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const csv = (head, rows) => [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n');
const ratio = (n, d) => (n == null || !d ? '' : (n / d).toFixed(4));
export const cohortCsv = (rows = []) => csv(['cohort_day', 'installs', ...DAYS, ...DAYS.map((k) => `${k}_rate`), 'note'],
  rows.map((r) => [r.day, r.installs, ...DAYS.map((k) => r[k]), ...DAYS.map((k) => ratio(r[k], r.installs)), r.note]));
export const floorCsv = (rows = []) => csv(['floor', 'clears', 'fails', 'fail_rate', 'player_days'],
  rows.map((r) => [r.floor, r.clears, r.fails, r.rate, r.players]));

function csvButton(label, name, text) {
  return h('button.link', {
    onclick: () => {
      // BOM: 엑셀이 한글 메모를 UTF-8로 읽게
      const a = h('a', { href: URL.createObjectURL(new Blob(['﻿', text], { type: 'text/csv;charset=utf-8' })), download: name });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    },
  }, label);
}
