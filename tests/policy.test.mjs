import test from 'node:test';
import assert from 'node:assert/strict';
import { units, money, tier, eligible, orderId } from '../src/policy.mjs';
test('decimal conversion is exact, including the smallest unit', () => {
  assert.equal(units('0.000001'), 1n);
  assert.equal(units('25.50'), 25500000n);
  assert.equal(money(1n), '0.000001');
  assert.equal(money(5000000000n), '5000.00');
  for (const x of [1n, 10n, 1010n, 10101n, 1000000n, 123450001n, 4999999999n])
    assert.equal(units(money(x)), x);
});
test('reject exponent notation, excess precision, numbers, zero and over-limit values', () => {
  for (const s of [
    '1e2',
    '0.0000001',
    1,
    -1,
    '0',
    '5000.000001',
    '-1',
    '',
    'NaN',
    ' 1',
    '01.0',
    '1.',
    null,
  ])
    assert.throws(() => units(s));
  assert.throws(() => orderId('abc'));
});
test('tier cutoffs are inclusive, with exact-unit boundary tests', () => {
  const values = ['5', '5.000001', '20', '20.000001', '100', '100.000001'];
  assert.deepEqual(
    values.map((x) => tier(units(x))),
    [1, 2, 2, 4, 4, 5],
  );
});
test('a payment in the current block has one confirmation', () => {
  const r = { status: 'paid', updated: 7 };
  assert(eligible(r, 7, 1));
  assert(!eligible(r, 8, 3));
  assert(eligible(r, 9, 3));
  assert(!eligible({ ...r, status: 'cancelled' }, 100, 1));
});
