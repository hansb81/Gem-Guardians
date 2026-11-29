// 큰 숫자 줄임 표기(표시 전용, ko/en 공통): 1만 미만 9,999, 그 이상 유효숫자 3자리 + 단위(12.3K, 4.56M, 789B).
// 내림이라 가진 것보다 많아 보이지 않는다(999,999 = 999K).
const UNITS = [[1e18, 'Qi'], [1e15, 'Qa'], [1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']];

export function formatNum(n) {
  if (!Number.isFinite(n)) return '0';
  const v = Math.round(n);
  if (v < 10000) return v.toLocaleString('en-US');
  const [unit, suffix] = UNITS.find(([u]) => v >= u);
  const digits = v < unit * 10 ? 2 : v < unit * 100 ? 1 : 0;
  const p = 10 ** digits;
  return (Math.floor(v / (unit / p)) / p).toFixed(digits) + suffix; // unit/p로 나눠야 4.56M이 4.55M으로 안 떨어진다
}
