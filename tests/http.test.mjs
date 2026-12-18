import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from '../src/server.mjs';
let app;
before(async () => {
  app = await start(0);
});
after(async () => {
  await app.close();
});
const post = (data, headers = {}) =>
  fetch(app.url + '/api/action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(data),
  });
const send = async (data) => {
  const r = await post(data);
  assert.equal(r.status, 200);
  return r.json();
};
test('HTTP validation rejects wrong type, origin and invalid amounts', async () => {
  assert.equal((await post({ action: 'create', amount: 5 })).status, 409);
  assert.equal(
    (await post({ action: 'create', amount: '50' }, { Origin: 'http://other.invalid' })).status,
    403,
  );
  assert.equal((await post({}, { 'Content-Type': 'text/plain' })).status, 403);
  assert.equal((await post({ action: 'mine', n: 1000 })).status, 409);
  assert.equal((await post({ action: 'pay', id: 'oops', buyer: 'Alice' })).status, 409);
  assert.equal((await fetch(app.url + '/api/state')).status, 200);
});
test('concurrent payment submissions produce one success and one conflict', async () => {
  const d = await send({ action: 'create', amount: '25.50' }),
    id = d.orders[0].id;
  const results = await Promise.all(
    ['Alice', 'Bob'].map((buyer) => post({ action: 'pay', id, buyer })),
  );
  assert.deepEqual(results.map((x) => x.status).sort(), [200, 409]);
  const s = await send({ action: 'mine', n: 2 });
  assert.equal(s.orders[0].confirmations, 3);
  assert.equal(s.balances.merchant, '25.50');
  assert(s.matches);
  const r = await send({ action: 'replace', id, variant: 'pending' });
  assert.equal(r.comparison.depth, 3);
  assert.equal(r.orders[0].status, 'pending');
  assert.equal(r.balances.merchant, '0.00');
  assert.equal((await post({ action: 'replace', id, variant: 'pending' })).status, 409);
});
test('six-place payment, alternate cancellation and resync agree with balances', async () => {
  const s = await send({ action: 'create', amount: '0.000001' }),
    id = s.orders[0].id;
  const p = await send({ action: 'pay', id, buyer: 'Bob' });
  assert.equal(p.balances.merchant, '0.000001');
  const r = await send({ action: 'replace', id, variant: 'cancelled' });
  assert.equal(r.comparison.truth, 'cancelled');
  const t = await send({ action: 'resync' });
  assert.equal(r.events, t.events);
  assert(t.matches);
});
