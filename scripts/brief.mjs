import { readFileSync, writeFileSync } from 'node:fs';
const r = (n) => readFileSync(n, 'utf8');
const dir = process.argv[2] ?? 'evidence';
const trials = JSON.parse(r(dir + '/trials.json')),
  scale = JSON.parse(r(dir + '/scaling.json'));
if (trials.length !== 96 || scale.length !== 30) throw new Error('Expected complete results.');
const data = JSON.stringify({ trials, scale }).replaceAll('<', '\\u003c');
const path = dir === 'evidence' ? 'docs/StablePay_Demo.html' : dir + '/StablePay_Demo.html';
writeFileSync(
  path,
  r('public/brief.template.html').replace('__DATA__', () => data),
);
console.log('Offline presentation:', path);
