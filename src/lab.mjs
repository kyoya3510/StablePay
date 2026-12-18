import { openChain, idFor } from './evm.mjs';
import { Ledger } from './ledger.mjs';
import { tier, money, orderId, units } from './policy.mjs';
export async function newLab(file = ':memory:') {
  const c = await openChain();
  let db;
  try {
    db = new Ledger(c, file);
  } catch (e) {
    await c.stop();
    throw e;
  }
  const names = new Map(Object.entries(c.accounts).map(([k, v]) => [v, k]));
  let last = null,
    serial = 0,
    tail = Promise.resolve(),
    message = '輸入一筆金額，建立第一張訂單。',
    comparison = null;
  const logs = [];
  function note(text, tx) {
    logs.unshift({
      text,
      tx: tx?.hash ?? null,
      gas: tx?.gas ?? null,
      block: tx?.height ?? db.head().height,
    });
    if (logs.length > 60) logs.pop();
  }
  async function view() {
    await db.sync();
    const head = db.head();
    const orders = db
      .list()
      .map((r) => ({
        ...r,
        amount: money(r.amount),
        tier: tier(r.amount),
        buyer: names.get(r.payer) ?? null,
        confirmations: r.status === 'paid' ? head.height - r.updated + 1 : 0,
      }));
    const balances = {};
    for (const [name, address] of Object.entries(c.accounts))
      balances[name] = money(await c.balance(address));
    const check = orders.reduce((a, x) => a + (x.status === 'paid' ? units(x.amount) : 0n), 0n);
    return {
      orders,
      balances,
      head,
      events: db.count(),
      repairs: db.history(),
      comparison,
      message,
      matches: money(check) === balances.merchant,
      logs: [...logs],
      chainId: 31337,
      shop: c.pay.address,
      token: c.token.address,
      canReplace: last ? { id: last.id, depth: head.height - last.block + 1 } : null,
    };
  }
  async function action(data) {
    if (!data || typeof data !== 'object') throw new Error('缺少動作。');
    await db.sync();
    switch (data.action) {
      case 'state':
        break;
      case 'create': {
        const u = units(data.amount);
        const id = idFor('StablePay/' + ++serial);
        const tx = await c.create(id, u);
        last = null;
        message = '已開立 ' + money(u) + ' dUSD 訂單。選擇付款人後即可收款。';
        note('建立訂單 ' + money(u) + ' dUSD', tx);
        break;
      }
      case 'pay':
      case 'cancel': {
        const id = orderId(data.id),
          row = db.get(id);
        if (row?.status !== 'pending') throw new Error('只能操作待付款訂單。');
        if (data.action === 'cancel') {
          const tx = await c.cancel(id);
          last = null;
          message = '商家已取消這張訂單。';
          note('商家取消訂單', tx);
          break;
        }
        if (!['Alice', 'Bob'].includes(data.buyer)) throw new Error('請選擇 Alice 或 Bob。');
        const a = c.accounts[data.buyer];
        if ((await c.balance(a)) < BigInt(row.amount)) throw new Error('此測試帳戶餘額不足。');
        const ap = await c.approve(a, BigInt(row.amount));
        last = null;
        note(data.buyer + ' 授權收款合約', ap);
        const snap = await c.snapshot();
        const tx = await c.purchase(id, a);
        last = { snap, id, block: tx.height };
        message = '付款已進入區塊。可增加確認數，或替換含有付款的區塊。';
        note(data.buyer + ' 付款 ' + money(row.amount) + ' dUSD', tx);
        break;
      }
      case 'mine': {
        if (!Number.isInteger(data.n) || data.n < 1 || data.n > 6)
          throw new Error('一次可增加 1 至 6 個區塊。');
        await c.mine(data.n);
        await db.sync();
        message = '增加 ' + data.n + ' 個空區塊，確認數隨之增加。';
        note(message);
        break;
      }
      case 'replace': {
        if (!last || last.id !== data.id) throw new Error('目前沒有可替換的付款區塊。');
        if (!['pending', 'cancelled'].includes(data.variant)) throw new Error('請選擇替換情境。');
        const old = db.head(),
          prev = db.get(last.id),
          depth = old.height - last.block + 1;
        const original = last;
        await c.revert(original.snap);
        last = null;
        let cancelTx = null;
        if (data.variant === 'cancelled') cancelTx = await c.cancel(original.id);
        await c.mine(depth - (cancelTx ? 1 : 0));
        const result = await db.sync();
        const now = db.head(),
          fresh = db.get(original.id),
          truth = await c.invoice(original.id);
        comparison = {
          oldHash: old.hash,
          newHash: now.hash,
          oldHeight: old.height,
          newHeight: now.height,
          before: prev.status,
          after: fresh.status,
          truth: truth.status,
          depth: result.depth,
          common: result.common,
          removed: result.removed,
          id: original.id,
          oldTx: prev.tx,
          oldBuyer: names.get(prev.payer),
        };
        message = '已移除舊分支上的付款。比較兩個同高度區塊的雜湊與訂單狀態。';
        note('替換 ' + depth + ' 個區塊，移除 ' + result.removed + ' 筆舊事件', cancelTx);
        break;
      }
      case 'resync': {
        const n = db.count();
        const r = await db.sync();
        message =
          '再次同步後，事件筆數由 ' + n + ' 變為 ' + db.count() + '，新增 ' + r.added + ' 個區塊。';
        note(message);
        break;
      }
      default:
        throw new Error('未知操作。');
    }
    return view();
  }
  // Serialize an entire approve / snapshot / pay / sync sequence, including readers.
  function perform(data) {
    const task = tail.then(() => action(data));
    tail = task.catch(() => {});
    return task;
  }
  return {
    perform,
    close: async () => {
      await tail;
      db.close();
      await c.stop();
    },
  };
}
