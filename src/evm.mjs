// The provider lives inside this process. No public RPC endpoint or user key is accepted.
import { readFileSync } from 'node:fs';
import { Interface, toQuantity, keccak256, toUtf8Bytes } from 'ethers';
import { UNIT } from './policy.mjs';
process.env.UWS_USE_FALLBACK = 'true';
const { default: ganache } = await import('ganache');
const artifact = (n) =>
  JSON.parse(readFileSync(new URL('../artifacts/' + n + '.json', import.meta.url), 'utf8'));
export const idFor = (s) => keccak256(toUtf8Bytes(String(s)));
const lower = (s) => s.toLowerCase();
const asNumber = (s) => Number(BigInt(s));
const getBlock = (b) => ({
  height: asNumber(b.number),
  hash: lower(b.hash),
  parent: lower(b.parentHash),
});
export async function openChain() {
  const rpc = ganache.provider({
    logging: { quiet: true },
    wallet: { totalAccounts: 3, defaultBalance: 1000 },
    chain: { chainId: 31337, hardfork: 'shanghai' },
    miner: { instamine: 'eager', timestampIncrement: 1 },
  });
  const call = (method, ...params) => rpc.request({ method, params });
  const stop = () => rpc.disconnect();
  async function send(from, to, data) {
    const nonce = await call('eth_getTransactionCount', from, 'pending');
    const tx = await call('eth_sendTransaction', {
      from,
      ...(to ? { to } : {}),
      nonce,
      data,
      gas: toQuantity(5_000_000),
    });
    const r = await call('eth_getTransactionReceipt', tx);
    if (!r || asNumber(r.status) !== 1) throw new Error('本機 EVM 拒絕交易，狀態未變更。');
    return {
      hash: r.transactionHash,
      blockHash: r.blockHash,
      height: asNumber(r.blockNumber),
      gas: asNumber(r.gasUsed),
      contract: r.contractAddress,
    };
  }
  try {
    if (asNumber(await call('eth_chainId')) !== 31337) throw new Error('Local lab only');
    const [merchant, Alice, Bob] = (await call('eth_accounts')).map(lower);
    const accounts = { merchant, Alice, Bob };
    async function deploy(name, args = []) {
      const a = artifact(name),
        abi = new Interface(a.abi);
      const address = lower(
        (await send(merchant, null, a.bytecode + abi.encodeDeploy(args).slice(2))).contract,
      );
      return {
        address,
        abi,
        write: (from, fn, ...params) => send(from, address, abi.encodeFunctionData(fn, params)),
        read: async (fn, ...params) =>
          abi.decodeFunctionResult(
            fn,
            await call(
              'eth_call',
              { to: address, data: abi.encodeFunctionData(fn, params) },
              'latest',
            ),
          ),
      };
    }
    const token = await deploy('MockUSD');
    const pay = await deploy('StablePay', [token.address]);
    for (const buyer of [Alice, Bob]) await token.write(merchant, 'mint', buyer, 5000n * UNIT);
    const block = async (n) => {
      const b = await call('eth_getBlockByNumber', n === 'latest' ? n : toQuantity(n), false);
      if (!b) throw new Error('找不到指定區塊，請重新同步。');
      return getBlock(b);
    };
    // Filter by contract, not by token transfers. Reject mixed snapshots.
    async function events(b) {
      const n = toQuantity(b.height);
      const logs = await call('eth_getLogs', { address: pay.address, fromBlock: n, toBlock: n });
      const result = [];
      for (const l of logs) {
        if (
          l.removed ||
          lower(l.blockHash) !== b.hash ||
          lower(l.address) !== pay.address ||
          asNumber(l.blockNumber) !== b.height
        )
          throw new Error('區塊與事件不相符。');
        const event = pay.abi.parseLog(l);
        if (!event) throw new Error('未知收款事件。');
        const a = event.args;
        result.push({
          kind: event.name,
          id: lower(a.invoiceId),
          merchant: a.merchant ? lower(a.merchant) : null,
          amount: a.amount?.toString() ?? null,
          payer: a.payer ? lower(a.payer) : null,
          tx: lower(l.transactionHash),
          idx: asNumber(l.logIndex),
          hash: b.hash,
          height: b.height,
        });
      }
      return result.sort((a, b) => a.idx - b.idx);
    }
    const anchor = await block('latest');
    return {
      stop,
      accounts,
      token,
      pay,
      anchor,
      block,
      events,
      identity: ['31337', (await block(0)).hash, pay.address, anchor.hash].join('/'),
      snapshot: () => call('evm_snapshot'),
      revert: async (s) => {
        if (!(await call('evm_revert', s))) throw new Error('快照已失效。');
      },
      mine: async (count) => {
        for (let i = 0; i < count; i++) await call('evm_mine');
      },
      create: (id, u) => pay.write(merchant, 'createInvoice', id, u),
      approve: (buyer, u) => token.write(buyer, 'approve', pay.address, u),
      purchase: (id, buyer) => pay.write(buyer, 'payInvoice', id),
      cancel: (id) => pay.write(merchant, 'cancelInvoice', id),
      balance: async (who) => (await token.read('balanceOf', who))[0],
      invoice: async (id) => {
        const [m, u, p, s] = await pay.read('invoices', id);
        return {
          id,
          status: ['none', 'pending', 'paid', 'cancelled'][Number(s)],
          amount: String(u),
          merchant: lower(m),
          payer: s === 2n ? lower(p) : null,
        };
      },
    };
  } catch (e) {
    await stop();
    throw e;
  }
}
