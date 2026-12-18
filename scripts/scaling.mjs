// A second, correct comparator: throw away the projection and rebuild from the deployment anchor.
// This program reports local work and latency, not network throughput.
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { writeFileSync, mkdirSync } from 'node:fs';
import { openChain, idFor } from '../src/evm.mjs';
import { Ledger } from '../src/ledger.mjs';
import { csv } from './metrics.mjs';
import { units } from '../src/policy.mjs';
const c = await openChain(),
  a = c.accounts.Alice,
  u = units('25.5');
const samples = [];
mkdirSync('results', { recursive: true });
function measuredChain() {
  const counter = { headers: 0, logs: 0 };
  return {
    counter,
    source: {
      ...c,
      block: async (h) => {
        counter.headers++;
        return c.block(h);
      },
      events: async (b) => {
        counter.logs++;
        return c.events(b);
      },
    },
  };
}
async function measure(db, counter) {
  counter.headers = counter.logs = 0;
  const start = performance.now(),
    repair = await db.sync(),
    ms = performance.now() - start;
  return { ...counter, affected: repair.affected, ms: +ms.toFixed(4) };
}
const inc = measuredChain(),
  full = measuredChain();
const l = new Ledger(inc.source);
try {
  let count = 0;
  for (const size of [10, 50, 200]) {
    while (count < size) {
      count++;
      await c.create(idFor('prefix-' + count), u);
    }
    await l.sync();
    for (let j = 0; j < 10; j++) {
      const before = await c.snapshot(),
        id = idFor('target-' + size + '-' + j);
      await c.create(id, u);
      await c.approve(a, u);
      const snap = await c.snapshot();
      await c.purchase(id, a);
      await l.sync();
      assert.equal(l.get(id).status, 'paid');
      await c.revert(snap);
      await c.mine(1);
      const fresh = new Ledger(full.source);
      try {
        let x, y;
        // Alternate timing order. Both DB schemas are set up outside the timed region.
        if (j % 2 === 0) {
          x = await measure(l, inc.counter);
          y = await measure(fresh, full.counter);
        } else {
          y = await measure(fresh, full.counter);
          x = await measure(l, inc.counter);
        }
        assert.deepEqual(l.list(), fresh.list());
        assert.equal(l.list().length, size + 1);
        assert.equal(l.get(id).status, (await c.invoice(id)).status);
        assert.equal(l.get(id).status, 'pending');
        samples.push({
          prefixOrders: size,
          repeat: j + 1,
          first: j % 2 ? 'full' : 'incremental',
          rows: size + 1,
          incHeaders: x.headers,
          fullHeaders: y.headers,
          incLogReads: x.logs,
          fullLogReads: y.logs,
          incRebuilt: x.affected,
          fullRebuilt: y.affected,
          incMs: x.ms,
          fullMs: y.ms,
          allRowsEqual: 1,
        });
      } finally {
        fresh.close();
      }
      await c.revert(before);
      await l.sync();
    }
    console.log('Compared 10 suffix replacements after', size, 'history orders.');
  }
  writeFileSync('results/scaling.csv', csv(samples));
  writeFileSync('results/scaling.json', JSON.stringify(samples, null, 2) + '\n');
} finally {
  l.close();
  await c.stop();
}
