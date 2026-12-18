import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { platform, arch } from 'node:os';
import { openChain, idFor } from '../src/evm.mjs';
import { Ledger } from '../src/ledger.mjs';
import { units, eligible } from '../src/policy.mjs';
import { strategies, summary, csv } from './metrics.mjs';
import { performance } from 'node:perf_hooks';
const root = 'results';
mkdirSync(root, { recursive: true });
const c = await openChain(),
  { Alice, Bob, merchant } = c.accounts;
const normal = [
  '0.5',
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  '15',
  '21',
  '25',
  '30',
  '40',
  '50',
  '80',
  '101',
  '120',
  '150',
  '175',
  '200',
  '220',
];
const cases = normal.map((a) => ['normal', a, 6]);
for (const s of ['pending', 'cancelled', 'repay'])
  for (const a of ['2', '10', '50', '200']) for (let d = 1; d <= 6; d++) cases.push([s, a, d]);
const rows = [];
const wrong = (x, t) =>
  Number(!x || ['status', 'amount', 'merchant', 'payer', 'id'].some((k) => x[k] !== t[k]));
function label(a) {
  return a === Alice ? 'Alice' : a === Bob ? 'Bob' : a === null ? 'none' : 'other';
}
try {
  for (const [scenario, amount, depth] of cases) {
    const initial = await c.snapshot(),
      n = rows.length + 1;
    const id = idFor('trial-' + n),
      u = units(amount);
    const baseline = new Ledger(c, ':memory:', { heightOnly: true }),
      canonical = new Ledger(c);
    try {
      const cr = await c.create(id, u);
      const ap = await c.approve(Alice, u);
      await c.approve(Bob, u); // Keep the alternate payer valid even in a one-block replacement.
      const point = await c.snapshot();
      const paid = await c.purchase(id, Alice);
      const waits = Object.fromEntries(Object.keys(strategies).map((s) => [s + 'Wait', null]));
      for (let i = 0; i < depth; i++) {
        if (i) await c.mine(1);
        await baseline.sync();
        await canonical.sync();
        const row = canonical.get(id),
          h = canonical.head().height;
        assert.equal(wrong(row, await c.invoice(id)), 0);
        assert.equal(wrong(baseline.get(id), row), 0);
        if (scenario === 'normal')
          for (const [name, k] of Object.entries(strategies)) {
            if (eligible(row, h, k(u))) waits[name + 'Wait'] ??= h - paid.height;
          }
      }
      const before = canonical.head(),
        seen = before.height - canonical.get(id).updated + 1;
      const balanceBefore = await c.balance(merchant);
      assert.equal(balanceBefore, u);
      assert.equal(seen, depth);
      if (scenario !== 'normal') {
        await c.revert(point);
        if (scenario === 'cancelled') await c.cancel(id);
        if (scenario === 'repay') await c.purchase(id, Bob);
        await c.mine(scenario === 'pending' ? depth : depth - 1);
      }
      const current = await c.block('latest');
      assert.equal(current.height, before.height);
      assert.equal(current.hash === before.hash, scenario === 'normal');
      const t0 = performance.now();
      await baseline.sync();
      const t1 = performance.now();
      const fix = await canonical.sync();
      const t2 = performance.now();
      const truth = await c.invoice(id),
        base = baseline.get(id),
        fresh = canonical.get(id);
      const afterBalance = await c.balance(merchant);
      assert.equal(truth.status, scenario === 'normal' || scenario === 'repay' ? 'paid' : scenario);
      assert.equal(afterBalance, truth.status === 'paid' ? u : 0n);
      assert.equal(fix.depth, scenario === 'normal' ? 0 : depth);
      rows.push({
        trial: n,
        scenario,
        units: String(u),
        confirmations: seen,
        invoiceId: id,
        oldTip: before.height,
        newTip: current.height,
        oldHash: before.hash,
        newHash: current.hash,
        aliceTx: paid.hash,
        common: fix.common,
        removedEvents: fix.removed,
        affectedOrders: fix.affected,
        balanceBefore: String(balanceBefore),
        balanceAfter: String(afterBalance),
        truthStatus: truth.status,
        truthPayer: label(truth.payer),
        baselineStatus: base.status,
        baselinePayer: label(base.payer),
        repairedStatus: fresh.status,
        repairedPayer: label(fresh.payer),
        baselineWrong: wrong(base, truth),
        repairedWrong: wrong(fresh, truth),
        createGas: cr.gas,
        approveGas: ap.gas,
        paymentGas: paid.gas,
        heightSyncMs: +(t1 - t0).toFixed(4),
        hashSyncMs: +(t2 - t1).toFixed(4),
        ...waits,
      });
      if (n % 12 === 0) console.log('Local EVM trials', n, '/', cases.length);
    } finally {
      baseline.close();
      canonical.close();
      await c.revert(initial);
    }
  }
  const stats = summary(rows);
  const meta = {
    runtime: process.version,
    os: platform() + ' ' + arch(),
    ganache: '7.9.2',
    solc: '0.8.30',
    hardfork: 'shanghai',
    chainId: 31337,
    token: c.token.address,
    payment: c.pay.address,
    accounts: c.accounts,
    anchor: c.anchor,
    sqliteMode: 'in-memory for paired trials',
    unit: '10^-6 dUSD',
  };
  for (const [key, value] of Object.entries({ trials: rows, summary: stats, environment: meta }))
    writeFileSync(root + '/' + key + '.json', JSON.stringify(value, null, 2) + '\n');
  writeFileSync(root + '/trials.csv', csv(rows));
  writeFileSync(root + '/policies.csv', csv(stats.policies));
  console.log(JSON.stringify(stats, null, 2));
} finally {
  await c.stop();
}
