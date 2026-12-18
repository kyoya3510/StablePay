'use strict';
const $ = (id) => document.getElementById(id);
const short = (h) => h.slice(0, 9) + '…' + h.slice(-6);
const label = { paid: '已付款', pending: '待付款', cancelled: '已取消' };
let state,
  busy = false;
function el(type, text, css) {
  const node = document.createElement(type);
  if (text !== undefined) node.textContent = text;
  if (css) node.className = css;
  return node;
}
function button(title, cls, fn) {
  const b = el('button', title, cls);
  b.onclick = fn;
  return b;
}
function row(title, value) {
  const line = el('div', '', 'row');
  line.append(el('span', title), el('b', value));
  return line;
}
function render() {
  if (!state) return;
  const s = state,
    k = $('policy').value;
  $('tip').textContent = '最新區塊 #' + s.head.height;
  $('hash').textContent = short(s.head.hash);
  $('hash').title = s.head.hash;
  $('merchant').textContent = s.balances.merchant;
  $('matched').textContent = s.matches ? '✓ 與帳本相符' : '請核對帳本';
  $('wallet').textContent = 'Alice  ' + s.balances.Alice + '　 /　 Bob  ' + s.balances.Bob + ' dUSD';
  $('hint').textContent =
    k === 'tiered'
      ? '金額 ≤5、≤20、≤100、>100 依序等 1、2、4、5 次確認。'
      : '達到 ' + k + ' 次確認後，畫面才會標示可出貨。';
  $('orderCount').textContent = '收款訂單 (' + s.orders.length + ')';
  const orders = $('orders');
  orders.replaceChildren();
  if (!s.orders.length) orders.append(el('p', '目前沒有訂單，先試試 25.50 dUSD。', 'empty'));
  s.orders.forEach((r) => {
    const target = k === 'tiered' ? r.tier : Number(k);
    const ready = r.confirmations >= target;
    const item = el('div', '', 'order'),
      line = el('div', '', 'orderTop'),
      bar = el('div', '', 'actions');
    const ref = el('div', '訂單 ' + short(r.id) + '  ·  #' + r.created, 'orderRef');
    ref.title = r.id;
    const paid = r.status === 'paid';
    const badge = paid ? (ready ? '達門檻，可出貨' : '已付款，等候確認') : label[r.status];
    line.append(
      el('b', r.amount + ' dUSD'),
      el('span', badge, 'pill ' + (paid ? (ready ? 'ok' : 'wait') : '')),
    );
    if (r.status === 'pending') {
      bar.append(
        button('付款', 'main', () => act({ action: 'pay', id: r.id, buyer: $('buyer').value })),
        button('取消訂單', '', () => act({ action: 'cancel', id: r.id })),
      );
    } else if (paid) {
      bar.append(
        el(
          'small',
          r.buyer +
            ' 付款　·　確認 ' +
            r.confirmations +
            ' / ' +
            target +
            '　·　' +
            (ready ? '條件已滿足' : '再等 ' + (target - r.confirmations) + ' 個區塊'),
        ),
      );
    } else bar.append(el('small', '商家已在區塊 #' + r.updated + ' 取消。'));
    item.append(ref, line, bar);
    const det = el('details', '', 'txDetails');
    det.append(el('summary', '交易證據'), el('code', r.tx), el('small', '訂單 ID'), el('code', r.id));
    item.append(det);
    orders.append(item);
  });
  $('count').textContent = s.events + ' 筆有效收款事件';
  $('logs').replaceChildren();
  for (const r of s.logs) {
    const line = el('div', '', 'log'),
      desc = el('div');
    desc.append(el('strong', r.text));
    if (r.tx)
      desc.append(el('small', 'Gas 用量 ' + Number(r.gas).toLocaleString('en-US')), el('code', r.tx));
    line.append(el('span', '#' + r.block), desc);
    $('logs').append(line);
  }
  if (!s.logs.length) $('logs').append(el('p', '開單後可查看交易雜湊與 Gas 用量。', 'empty'));
  $('replaceInfo').textContent = s.canReplace
    ? '最近付款已有 ' + s.canReplace.depth + ' 次確認。替換後鏈高不變，舊付款會消失。'
    : '付款後，可在此模擬同高度區塊被替換。';
  const cmp = $('comparison'),
    m = s.comparison;
  cmp.replaceChildren(el('h2', '上次重組的對帳結果'));
  if (!m) cmp.append(el('p', '模擬重組後，這裡會比較只看高度、檢查雜湊，以及直接查詢合約的結果。'));
  else {
    cmp.append(
      el('p', '重組當下的紀錄，訂單 ' + short(m.id) + '。'),
      row('共同祖先', '#' + m.common),
      row('移除區塊', m.depth + ' 個'),
      row('舊鏈 #' + m.oldHeight, short(m.oldHash)),
      row('新鏈 #' + m.newHeight, short(m.newHash)),
      row('只看高度會保留', label[m.before]),
      row('雜湊重建後', label[m.after]),
      row('直接查詢合約', label[m.truth]),
    );
    const d = el('details');
    d.append(
      el('summary', '完整區塊雜湊'),
      el('small', '舊鏈'),
      el('code', m.oldHash),
      el('small', '新鏈'),
      el('code', m.newHash),
    );
    cmp.append(d);
  }
  $('contracts').replaceChildren(
    el('small', 'StablePay'),
    el('code', s.shop),
    el('small', 'MockUSD'),
    el('code', s.token),
  );
  lock();
}
function lock() {
  for (const b of document.querySelectorAll('button')) b.disabled = busy;
  for (const id of ['replace', 'cancelFork']) $(id).disabled = busy || !state?.canReplace;
}
async function act(body) {
  if (busy) return;
  busy = true;
  lock();
  $('message').className = '';
  $('message').textContent = '正在同步本機測試鏈…';
  try {
    const res = await fetch(
      body ? '/api/action' : '/api/state',
      body
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }
        : {},
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    state = data;
    render();
    $('message').textContent = data.message;
  } catch (e) {
    $('message').className = 'error';
    $('message').textContent = e.message;
  } finally {
    busy = false;
    lock();
  }
}
$('create').onsubmit = (e) => {
  e.preventDefault();
  act({ action: 'create', amount: $('amount').value.trim() });
};
$('one').onclick = () => act({ action: 'mine', n: 1 });
$('two').onclick = () => act({ action: 'mine', n: 2 });
$('sync').onclick = () => act({ action: 'resync' });
$('replace').onclick = () => act({ action: 'replace', variant: 'pending', id: state.canReplace.id });
$('cancelFork').onclick = () =>
  act({ action: 'replace', variant: 'cancelled', id: state.canReplace.id });
$('policy').onchange = render;
act();
