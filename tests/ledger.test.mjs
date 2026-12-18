import test, { before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openChain, idFor } from '../src/evm.mjs';
import { Ledger } from '../src/ledger.mjs';
let c, a, b, l, s;
const i = idFor('a'),
  j = idFor('b'),
  u = 2000000n;
before(async () => {
  c = await openChain();
  a = c.accounts.Alice;
  b = c.accounts.Bob;
});
beforeEach(async () => {
  s = await c.snapshot();
  l = new Ledger(c);
});
afterEach(async () => {
  l.close();
  await c.revert(s);
});
after(async () => {
  await c.stop();
});
test('same-height replacement leaves height baseline stale and repairs new ledger', async () => {
  const old = new Ledger(c, ':memory:', { heightOnly: true });
  try {
    await c.create(i, u);
    await c.approve(a, u);
    const point = await c.snapshot();
    await c.purchase(i, a);
    await l.sync();
    await old.sync();
    await c.revert(point);
    await c.mine(1);
    const fix = await l.sync();
    await old.sync();
    assert.equal(old.get(i).status, 'paid');
    assert.equal(l.get(i).status, 'pending');
    assert.equal(fix.removed, 1);
    assert.equal(l.history().length, 1);
    assert.equal(l.count(), 1);
  } finally {
    old.close();
  }
});
test('shorter chain removes orphan creation without touching earlier orders', async () => {
  await c.create(i, u);
  const point = await c.snapshot();
  await c.create(j, u);
  await c.approve(a, u);
  await c.purchase(j, a);
  await l.sync();
  const saved = l.get(i);
  await c.revert(point);
  const r = await l.sync();
  assert.equal(r.depth, 3);
  assert.equal(r.removed, 2);
  assert.deepEqual(l.get(i), saved);
  assert.equal(l.get(j), undefined);
});
test('longer replacement branch changes payer and keeps paid status', async () => {
  await c.create(i, u);
  await c.approve(a, u);
  await c.approve(b, u);
  const point = await c.snapshot();
  await c.purchase(i, a);
  await c.mine(2);
  await l.sync();
  await c.revert(point);
  await c.purchase(i, b);
  await c.mine(3);
  const repair = await l.sync();
  assert.equal(repair.depth, 3);
  assert.equal(l.get(i).payer, b);
  assert.equal(l.get(i).status, 'paid');
  assert.equal(l.count(), 2);
});
test('cancel on new branch clears previous payer and replay is idempotent', async () => {
  await c.create(i, u);
  await c.approve(a, u);
  const point = await c.snapshot();
  await c.purchase(i, a);
  await l.sync();
  await c.revert(point);
  await c.cancel(i);
  await Promise.all([l.sync(), l.sync(), l.sync()]);
  assert.equal(l.get(i).status, 'cancelled');
  assert.equal(l.get(i).payer, null);
  assert.equal(l.history().length, 1);
  assert.equal(l.count(), 2);
});
test('duplicate event in a batch is counted once', async () => {
  const mirror = new Ledger({
    ...c,
    events: async (h) => {
      const es = await c.events(h);
      return [...es, ...es];
    },
  });
  try {
    await c.create(i, u);
    await c.approve(a, u);
    await c.purchase(i, a);
    await mirror.sync();
    assert.equal(mirror.count(), 2);
    assert.equal(mirror.get(i).status, 'paid');
  } finally {
    mirror.close();
  }
});
test('mid-rebuild exception rolls back both old-branch deletion and cursor', async () => {
  await c.create(i, u);
  await c.approve(a, u);
  const point = await c.snapshot();
  await c.purchase(i, a);
  await l.sync();
  const old = l.head();
  await c.revert(point);
  await c.cancel(i);
  const saved = l.rebuild;
  l.rebuild = () => {
    throw new Error('injected interruption');
  };
  await assert.rejects(l.sync(), /interruption/);
  assert.deepEqual(l.head(), old);
  assert.equal(l.count(), 2);
  assert.equal(l.get(i).status, 'paid');
  assert.equal(l.history().length, 0);
  l.rebuild = saved;
  await l.sync();
  assert.equal(l.get(i).status, 'cancelled');
});
test('mismatched payment amount fails the entire batch', async () => {
  await c.create(i, u);
  await c.approve(a, u);
  await c.purchase(i, a);
  const db = new Ledger({
    ...c,
    events: async (h) =>
      (await c.events(h)).map((e) => (e.kind === 'InvoicePaid' ? { ...e, amount: '1' } : e)),
  });
  try {
    await assert.rejects(db.sync(), /Payment mismatch/);
    assert.equal(db.count(), 0);
    assert.equal(db.head().height, c.anchor.height);
  } finally {
    db.close();
  }
});
test('inconsistent parent header fails before mutation', async () => {
  await c.create(i, u);
  const db = new Ledger({
    ...c,
    block: async (n) => {
      const h = await c.block(n);
      return n === c.anchor.height + 1 ? { ...h, parent: 'unexpected' } : h;
    },
  });
  try {
    await assert.rejects(db.sync(), /不連續/);
    assert.equal(db.count(), 0);
  } finally {
    db.close();
  }
});
test('disk restart continues from previous cursor and refuses a different deployment', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'stablepay-')),
    file = join(dir, 'test.db');
  try {
    const db = new Ledger(c, file);
    await c.create(i, u);
    await db.sync();
    db.close();
    await c.approve(a, u);
    await c.purchase(i, a);
    const restored = new Ledger(c, file);
    await restored.sync();
    assert.equal(restored.get(i).payer, a);
    assert.equal(restored.count(), 2);
    restored.close();
    assert.throws(() => new Ledger({ ...c, identity: 'different' }, file), /不符/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
