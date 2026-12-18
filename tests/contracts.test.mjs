import test, { before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { openChain, idFor } from '../src/evm.mjs';
import { units } from '../src/policy.mjs';
let c, merchant, Alice, Bob, s;
const id = idFor('contract'),
  u = units('25.5');
before(async () => {
  c = await openChain();
  ({ merchant, Alice, Bob } = c.accounts);
});
beforeEach(async () => {
  s = await c.snapshot();
});
afterEach(async () => {
  await c.revert(s);
});
after(async () => {
  await c.stop();
});
const refused = (promise) => assert.rejects(promise, /EVM/);
test('mock token uses six decimals and restricts minting', async () => {
  assert.equal((await c.token.read('decimals'))[0], 6n);
  await refused(c.token.write(Alice, 'mint', Bob, u));
});
test('only shop can create invoices and only once per nonzero ID', async () => {
  await refused(c.pay.write(Alice, 'createInvoice', id, u));
  await refused(c.create('0x' + '0'.repeat(64), u));
  await refused(c.create(id, 0n));
  await c.create(id, u);
  await refused(c.create(id, u));
});
test('approval alone moves no funds, then payment conserves balances', async () => {
  await c.create(id, u);
  const before = await c.balance(Alice);
  await c.approve(Alice, u);
  assert.equal(await c.balance(merchant), 0n);
  await c.purchase(id, Alice);
  assert.equal(await c.balance(Alice), before - u);
  assert.equal(await c.balance(merchant), u);
  assert.equal(await c.balance(c.pay.address), 0n);
  assert.equal((await c.invoice(id)).payer, Alice);
  assert.equal((await c.token.read('allowance', Alice, c.pay.address))[0], 0n);
});
test('insufficient allowance reverts the state change', async () => {
  await c.create(id, u);
  await c.approve(Alice, u - 1n);
  await refused(c.purchase(id, Alice));
  assert.equal((await c.invoice(id)).status, 'pending');
  assert.equal(await c.balance(merchant), 0n);
});
test('same order cannot be paid twice, even by a second payer', async () => {
  await c.create(id, u);
  await c.approve(Alice, u);
  await c.approve(Bob, u);
  await c.purchase(id, Alice);
  await refused(c.purchase(id, Bob));
  await refused(c.cancel(id));
  assert.equal(await c.balance(merchant), u);
});
test('only merchant can cancel and a cancelled invoice cannot be paid', async () => {
  await c.create(id, u);
  await refused(c.pay.write(Alice, 'cancelInvoice', id));
  await c.cancel(id);
  await c.approve(Alice, u);
  await refused(c.purchase(id, Alice));
  assert.equal((await c.invoice(id)).status, 'cancelled');
});
test('self payment is rejected even with balance and allowance', async () => {
  await c.token.write(merchant, 'mint', merchant, u);
  await c.create(id, u);
  await c.approve(merchant, u);
  await refused(c.purchase(id, merchant));
});
