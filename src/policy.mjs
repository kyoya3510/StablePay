// All amounts enter the application as strings. 1 dUSD = 10^6 base units.
export const UNIT = 1_000_000n;
export function units(input) {
  if (typeof input !== 'string' || !/^(0|[1-9]\d{0,5})(\.\d{1,6})?$/.test(input))
    throw new Error('請輸入正數，最多 6 位小數，勿使用科學記號。');
  const [a, b = ''] = input.split('.');
  const u = BigInt(a) * UNIT + BigInt(b.padEnd(6, '0'));
  if (u < 1n || u > 5000n * UNIT) throw new Error('單筆金額須在 0.000001 至 5,000 dUSD 之間。');
  return u;
}
export function money(u) {
  u = BigInt(u);
  return (
    String(u / UNIT) +
    '.' +
    String(u % UNIT)
      .padStart(6, '0')
      .replace(/0{1,4}$/, '')
  );
}
export function tier(u) {
  u = BigInt(u);
  return u <= 5n * UNIT ? 1 : u <= 20n * UNIT ? 2 : u <= 100n * UNIT ? 4 : 5;
}
export function eligible(row, height, k) {
  return row?.status === 'paid' && height - row.updated + 1 >= k;
}
export function orderId(id) {
  if (typeof id !== 'string' || !/^0x[0-9a-f]{64}$/.test(id)) throw new Error('訂單編號不正確。');
  return id;
}
