import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatNum } from '../src/render/formatNum.js';

test('formatNum: 1만 미만은 쉼표, 그 이상은 유효숫자 3자리 + 단위(내림)', () => {
  const cases = [
    [0, '0'], [999, '999'], [1000, '1,000'], [9999, '9,999'], [10000, '10.0K'], [12345, '12.3K'],
    [99999, '99.9K'], [100000, '100K'], [999999, '999K'], [1e6, '1.00M'], [4560000, '4.56M'], [789e9, '789B'],
    [999999999999, '999B'], [1e12, '1.00T'], [1e14, '100T'], [1e15 - 1, '999T'], [1e15, '1.00Qa'], [1e18, '1.00Qi'], [1.234e20, '123Qi'], [1e21, '1.00Sx'], [4.56e23, '456Sx'], [1e24, '1.00Sp'], [1e27, '1.00Oc'], [1.5e30, '1500Oc'],
    [9999.4, '9,999'], [9999.5, '10.0K'], [NaN, '0'], [undefined, '0'],
  ];
  for (const [n, s] of cases) assert.equal(formatNum(n), s, String(n));
});

test('formatNum: 유효숫자 3자리 값은 단위마다 그대로(부동소수 내림 오차 없음)', () => {
  for (const [e, s] of [[6, 'M'], [9, 'B'], [12, 'T'], [15, 'Qa'], [18, 'Qi'], [21, 'Sx'], [24, 'Sp'], [27, 'Oc']]) {
    for (let k = 100; k < 1000; k++) assert.equal(formatNum(k * 10 ** (e - 2)), (k / 100).toFixed(2) + s);
  }
});
