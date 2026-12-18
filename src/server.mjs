import http from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { newLab } from './lab.mjs';
const base = fileURLToPath(new URL('../', import.meta.url));
const files = {
  '/': ['public/index.html', 'text/html'],
  '/style.css': ['public/style.css', 'text/css'],
  '/app.js': ['public/app.js', 'text/javascript'],
  '/show': ['docs/StablePay_Demo.html', 'text/html'],
  '/evidence.csv': ['evidence/trials.csv', 'text/csv'],
};
export async function start(port = 3000, file = ':memory:') {
  const lab = await newLab(file);
  const server = http.createServer(async (req, res) => {
    const json = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    };
    const local = '127.0.0.1:' + server.address().port,
      domain = 'localhost:' + server.address().port;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(
      'Content-Security-Policy',
      req.url === '/show'
        ? "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'"
        : "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'",
    );
    if (![local, domain].includes(req.headers.host)) return json(403, { error: '僅限本機。' });
    try {
      if (req.method === 'GET' && Object.hasOwn(files, req.url)) {
        const [name, mime] = files[req.url],
          data = readFileSync(path.join(base, name));
        res.writeHead(200, { 'Content-Type': mime + '; charset=utf-8' });
        return res.end(data);
      }
      if (req.method === 'GET' && req.url === '/api/state')
        return json(200, await lab.perform({ action: 'state' }));
      if (req.method === 'POST' && req.url === '/api/action') {
        if (
          (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) ||
          !/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')
        )
          return json(403, { error: '需要同源 JSON 請求。' });
        let bytes = 0;
        const body = [];
        for await (const chunk of req) {
          bytes += chunk.length;
          if (bytes > 4096) return json(413, { error: '資料過長。' });
          body.push(chunk);
        }
        const data = JSON.parse(Buffer.concat(body).toString('utf8'));
        return json(200, await lab.perform(data));
      }
      json(404, { error: '找不到資源。' });
    } catch (e) {
      if (e instanceof SyntaxError) return json(400, { error: '無效 JSON。' });
      if (/[\u3400-\u9fff]/.test(e.message)) return json(409, { error: e.message });
      console.error(e);
      json(500, { error: '本機實驗發生錯誤，請檢查終端機。' });
    }
  });
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', resolve);
    });
  } catch (e) {
    await lab.close();
    throw e;
  }
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      await lab.close();
    },
  };
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('PORT 必須在 1 到 65535 之間。');
  const data = path.join(base, 'data');
  mkdirSync(data, { recursive: true });
  const folder = mkdtempSync(path.join(data, 'lab-'));
  const app = await start(port, path.join(folder, 'ledger.db'));
  console.log(
    'StablePay  |  ' +
      app.url +
      '\n本機測試鏈 31337。新工作階段的帳本儲存在 ' +
      folder +
      '\n按 Ctrl+C 結束。',
  );
  let closing = false;
  for (const sig of ['SIGINT', 'SIGTERM'])
    process.on(sig, async () => {
      if (!closing) {
        closing = true;
        await app.close();
      }
    });
}
