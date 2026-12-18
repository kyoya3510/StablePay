import { tier } from '../src/policy.mjs';
export const strategies = {
  k1: () => 1,
  k2: () => 2,
  k3: () => 3,
  k4: () => 4,
  k5: () => 5,
  k6: () => 6,
  tiered: tier,
};
export function summary(rows) {
  const forks = rows.filter((r) => r.scenario !== 'normal'),
    normal = rows.filter((r) => r.scenario === 'normal');
  const unpaid = forks.filter((r) => r.truthStatus !== 'paid');
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  const total = (xs) => xs.reduce((a, b) => a + BigInt(b.units), 0n);
  const stats = (xs) => ({
    n: xs.length,
    heightMismatch: sum(xs.map((r) => r.baselineWrong)),
    canonicalMismatch: sum(xs.map((r) => r.repairedWrong)),
  });
  const policies = Object.entries(strategies).map(([name, k]) => {
    const early = unpaid.filter((r) => r.confirmations >= k(r.units));
    const delay = normal.map((r) => r[name + 'Wait']);
    return {
      name,
      cases: early.length,
      exposedUnits: total(early).toString(),
      meanExtraBlocks: sum(delay) / delay.length,
      maxExtraBlocks: Math.max(...delay),
    };
  });
  return {
    normal: stats(normal),
    forks: stats(forks),
    byScenario: Object.fromEntries(
      ['pending', 'cancelled', 'repay'].map((s) => [s, stats(forks.filter((r) => r.scenario === s))]),
    ),
    unpaid: { n: unpaid.length, totalUnits: total(unpaid).toString() },
    policies,
  };
}
export function csv(rows) {
  const cols = Object.keys(rows[0]);
  return (
    [cols.join(','), ...rows.map((r) => cols.map((k) => String(r[k] ?? '')).join(','))].join('\n') +
    '\n'
  );
}
