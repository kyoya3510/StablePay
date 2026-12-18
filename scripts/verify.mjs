// Independent checks of counted outcomes. Does not import the experiment's aggregate function.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
const dir = process.argv[2] ?? (existsSync('results/trials.json') ? 'results' : 'evidence');
const read = (n) => readFileSync(dir + '/' + n, 'utf8');
const rows = JSON.parse(read('trials.json')),
  s = JSON.parse(read('summary.json'));
assert.equal(rows.length, 96);
assert.equal(new Set(rows.map((r) => r.invoiceId)).size, 96);
const unique = new Set();
const discrepancies = (prefix, r) =>
  +(r[prefix + 'Payer'] !== r.truthPayer || r[prefix + 'Status'] !== r.truthStatus);
const normal = rows.filter((r) => r.scenario === 'normal');
assert.equal(normal.length, 24);
for (const r of rows) {
  const fork = r.scenario !== 'normal';
  assert.equal(r.oldTip, r.newTip);
  assert.equal(r.oldHash !== r.newHash, fork);
  assert.equal(r.balanceBefore, r.units);
  assert.equal(r.balanceAfter, r.truthStatus === 'paid' ? r.units : '0');
  assert.equal(r.oldTip - r.common, fork ? r.confirmations : 0);
  assert.equal(r.baselineWrong, discrepancies('baseline', r));
  assert.equal(r.repairedWrong, discrepancies('repaired', r));
  assert.equal(r.repairedWrong, 0);
  assert.equal(r.baselineWrong, +fork);
  assert.equal(
    r.truthPayer,
    { normal: 'Alice', pending: 'none', cancelled: 'none', repay: 'Bob' }[r.scenario],
  );
  if (fork) unique.add([r.scenario, r.units, r.confirmations].join('/'));
}
assert.equal(unique.size, 72);
for (const type of ['pending', 'cancelled', 'repay'])
  for (const u of [2, 10, 50, 200])
    for (let d = 1; d <= 6; d++) assert(unique.has([type, u * 1000000, d].join('/')));
assert.deepEqual(s.forks, { n: 72, heightMismatch: 72, canonicalMismatch: 0 });
assert.deepEqual(s.normal, { n: 24, heightMismatch: 0, canonicalMismatch: 0 });
assert.equal(s.policies.length, 7);
for (const p of s.policies) {
  const k = (r) =>
    p.name === 'tiered'
      ? +r.units <= 5e6
        ? 1
        : +r.units <= 20e6
          ? 2
          : +r.units <= 100e6
            ? 4
            : 5
      : +p.name[1];
  const lost = rows.filter((r) => r.balanceAfter === '0' && r.confirmations >= k(r));
  assert.equal(lost.length, p.cases);
  assert.equal(
    lost.reduce((a, r) => a + BigInt(r.units), 0n),
    BigInt(p.exposedUnits),
  );
  for (const r of normal) assert.equal(r[p.name + 'Wait'], k(r) - 1);
  assert.equal(normal.reduce((a, r) => a + k(r) - 1, 0) / 24, p.meanExtraBlocks);
  assert.equal(Math.max(...normal.map((r) => k(r) - 1)), p.maxExtraBlocks);
}
for (const [file, data] of [
  ['trials.csv', rows],
  ['policies.csv', s.policies],
]) {
  const [header, ...lines] = read(file).trim().split(/\r?\n/);
  assert.equal(lines.length, data.length);
  lines.forEach((line, i) =>
    assert.equal(
      line,
      header
        .split(',')
        .map((k) => data[i][k] ?? '')
        .join(','),
    ),
  );
}
console.log('Verified', dir, ': 96 trials, 72 replacements, 7 policies and CSV/JSON agreement.');
if (existsSync(dir + '/scaling.json')) {
  const sc = JSON.parse(read('scaling.json'));
  assert.equal(sc.length, 30);
  const [hd, ...lines] = read('scaling.csv').trim().split(/\r?\n/);
  assert.equal(lines.length, sc.length);
  lines.forEach((line, i) =>
    assert.equal(
      line,
      hd
        .split(',')
        .map((k) => sc[i][k])
        .join(','),
    ),
  );
  for (const n of [10, 50, 200]) {
    const set = sc.filter((x) => x.prefixOrders === n);
    assert.equal(set.length, 10);
    assert.equal(new Set(set.map((x) => x.repeat)).size, 10);
    const med = (k) => {
      const v = set.map((x) => x[k]).sort((x, y) => x - y);
      return (v[4] + v[5]) / 2;
    };
    for (const x of set) {
      assert.equal(x.incLogReads, 1);
      assert.equal(x.fullLogReads, n + 3);
      assert.equal(x.incRebuilt, 1);
      assert.equal(x.fullRebuilt, n + 1);
      assert.equal(x.allRowsEqual, 1);
      assert.equal(x.rows, n + 1);
    }
    console.log(
      n,
      'history orders: median incremental',
      med('incMs').toFixed(3),
      'ms, full',
      med('fullMs').toFixed(3),
      'ms',
    );
  }
  console.log('Verified all 30 scaling trials.');
} else console.log('Scaling data not present in this run. Run npm run scale to include it.');
