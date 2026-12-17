// 버전(docs/app-update.md §4-4): 마켓별 최근 7일 접속자의 빌드 분포 + 최소 빌드·최신 빌드·표시 버전 [저장].
// 판정: 내 빌드 < 최소 = 업데이트 필요(게임 진입 불가), < 최신 = 업데이트 권유. 앱 배포 없이 바로 반영(다음 hello부터).
import { call, isOwner, write } from './api.js';
import { h, kst, num, reasonText, toast, writeButton } from './ui.js';

const NAMES = { android: 'Google Play', onestore: '원스토어', web: '웹', toss: '토스', ios: 'iOS', 'onestore-web': '원스토어 웹', desktop: '데스크탑' };
// app_build 0 = appBuild를 안 보내는 앱(1.0.5 = 빌드 16 이하) 또는 이 기능 배포 전에 마지막으로 접속
const buildName = (b) => (b ? `빌드 ${b}` : '옛 앱(16 이하)');

export async function render(root) {
  const r = await call('version.list');
  if (!r.ok) return root.replaceChildren(h('div.red', reasonText(r)));
  const reload = () => render(root);
  root.replaceChildren(
    h('h1', '버전'),
    h('div.muted', { style: 'margin-bottom:8px' },
      '최신 빌드는 그 마켓에서 출시가 100% 풀린 것을 확인한 뒤에 올려요(Play·원스토어 따로). 최소 빌드는 평소엔 그대로 - 올리기 하루 전에 공지 우편.'),
    ...r.versions.map((v) => row(v, r.dist.filter((d) => d.platform === v.platform), reload)), // replaceChildren는 배열을 못 받는다
  );
}

function row(v, dist, reload) {
  const total = dist.reduce((a, d) => a + d.n, 0);
  const below = (b) => dist.filter((d) => d.build < b).reduce((a, d) => a + d.n, 0);
  const n = (val) => Object.assign(h('input', { type: 'number', min: 0, max: 1000000, step: 1, style: 'width:90px' }), { value: String(val) });
  const min = n(v.min_build);
  const latest = n(v.latest_build);
  const ver = Object.assign(h('input', { placeholder: '예 1.0.7', maxLength: 32, style: 'width:90px' }), { value: v.latest_version ?? '' });
  const impact = h('span.muted');
  const showImpact = () => {
    const m = Number(min.value);
    impact.textContent = Number.isInteger(m) && m > 0 ? `빌드 ${m} 미만 ${num(below(m))}명(최근 7일)` : '';
  };
  min.addEventListener('input', showImpact);
  showImpact();
  let body = null;
  const save = writeButton('저장', {
    cls: 'primary',
    confirm: () => {
      const m = Number(min.value), l = Number(latest.value);
      const ok = (x) => Number.isInteger(x) && x >= 0 && x <= 1000000;
      if (!ok(m) || !ok(l) || min.value === '' || latest.value === '') return void toast('빌드는 0~1000000 정수', false);
      if (m > l) return void toast('최소 빌드가 최신 빌드보다 클 수 없어요', false);
      body = { platform: v.platform, minBuild: m, latestBuild: l, latestVersion: ver.value.trim() || null };
      const danger = [];
      if (m > v.min_build) danger.push(`최소 빌드를 올려요: 최근 7일 접속자 중 빌드 ${m} 미만 ${num(below(m))}명이 업데이트할 때까지 게임에 못 들어갑니다`);
      return {
        title: `${NAMES[v.platform] ?? v.platform} 버전 저장`, okLabel: '저장', danger,
        lines: [`최소 빌드 ${v.min_build} → ${m}`, `최신 빌드 ${v.latest_build} → ${l}`, `표시 버전 ${v.latest_version ?? '-'} → ${body.latestVersion ?? '-'}`],
      };
    },
    send: (reason) => write('version.set', body, reason),
    okText: '저장했어요',
    then: reload,
  });
  return h('div.panel', { style: 'margin-bottom:10px' },
    h('div', h('b', NAMES[v.platform] ?? v.platform), h('span.muted', ` (${v.platform}) · 마지막 변경 ${kst(v.updated_at) || '-'}`)),
    h('div', { style: 'margin:6px 0' }, total
      ? dist.map((d) => h('span', { style: 'margin-right:12px' }, `${buildName(d.build)} → ${Math.round((d.n * 100) / total)}% (${num(d.n)}명)`))
      : h('span.muted', '최근 7일 접속 없음')),
    h('div.row', h('label', '최소 빌드 ', min), impact, h('label', '최신 빌드 ', latest), h('label', '표시 버전 ', ver), isOwner() && save),
  );
}
