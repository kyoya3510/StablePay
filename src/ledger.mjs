import { DatabaseSync } from 'node:sqlite';
// Events describe current canonical blocks. "repairs" is an audit trail, never an input to balances.
export class Ledger {
  constructor(chain, file = ':memory:', { heightOnly = false } = {}) {
    this.chain = chain;
    this.heightOnly = heightOnly;
    this.sql = new DatabaseSync(file);
    const d = this.sql;
    d.exec(`
      PRAGMA foreign_keys=ON;
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS network(singleton INTEGER PRIMARY KEY CHECK(singleton=1), identity TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS blocks(h INTEGER PRIMARY KEY,hash TEXT UNIQUE NOT NULL,parent TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS events(
        hash TEXT NOT NULL REFERENCES blocks(hash) ON DELETE CASCADE,
        h INTEGER NOT NULL,idx INTEGER NOT NULL,tx TEXT NOT NULL,invoice TEXT NOT NULL,
        kind TEXT NOT NULL,merchant TEXT,amount TEXT,payer TEXT,PRIMARY KEY(hash,idx),UNIQUE(tx,idx));
      CREATE INDEX IF NOT EXISTS invoice_events ON events(invoice,h,idx);
      CREATE INDEX IF NOT EXISTS event_heights ON events(h);
      CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,amount TEXT NOT NULL,merchant TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('paid','pending','cancelled')),payer TEXT,
        created INTEGER NOT NULL,updated INTEGER NOT NULL, tx TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS repairs(seq INTEGER PRIMARY KEY,common INTEGER,oldTip INTEGER,newTip INTEGER,
        oldHash TEXT,newHash TEXT,removed INTEGER,affected INTEGER);`);
    const key = chain.identity + (heightOnly ? '/baseline' : '/canonical');
    const last = d.prepare('SELECT identity FROM network').get();
    if (last && last.identity !== key) {
      this.close();
      throw new Error('資料庫與本機部署不符。');
    }
    if (!last) {
      const b = chain.anchor;
      d.exec('BEGIN IMMEDIATE');
      d.prepare('INSERT INTO network VALUES(1,?)').run(key);
      d.prepare('INSERT INTO blocks VALUES(?,?,?)').run(b.height, b.hash, b.parent);
      d.exec('COMMIT');
    }
  }
  head() {
    return this.sql
      .prepare('SELECT h AS height,hash,parent FROM blocks ORDER BY h DESC LIMIT 1')
      .get();
  }
  list() {
    return this.sql.prepare('SELECT * FROM orders ORDER BY created DESC,id').all();
  }
  get(id) {
    return this.sql.prepare('SELECT * FROM orders WHERE id=?').get(id);
  }
  history() {
    return this.sql.prepare('SELECT * FROM repairs ORDER BY seq DESC LIMIT 10').all();
  }
  count() {
    return this.sql.prepare('SELECT count(*) AS n FROM events').get().n;
  }
  close() {
    this.sql.close();
  }
  // Single writer. A queued call starts only after the previous call committed or rolled back.
  sync() {
    const task = (this.tail ?? Promise.resolve()).then(() => this.scan());
    this.tail = task.catch(() => {});
    return task;
  }
  async scan() {
    const c = this.chain,
      old = this.head(),
      tip = await c.block('latest');
    if (this.heightOnly && old.height > tip.height) throw new Error('Height decreased');
    let common = Math.min(old.height, tip.height);
    const at = this.sql.prepare('SELECT hash FROM blocks WHERE h=?');
    if (!this.heightOnly) {
      while (common >= c.anchor.height && at.get(common)?.hash !== (await c.block(common)).hash)
        common--;
      if (common < c.anchor.height) throw new Error('找不到共同祖先，請核對部署。');
    }
    let parent = at.get(common).hash;
    const batch = [];
    for (let h = common + 1; h <= tip.height; h++) {
      const b = await c.block(h);
      if (b.height !== h || (!this.heightOnly && b.parent !== parent))
        throw new Error('區塊鏈不連續。');
      batch.push({ ...b, logs: await c.events(b) });
      parent = b.hash;
    }
    if (!this.heightOnly && (parent !== tip.hash || (await c.block(tip.height)).hash !== tip.hash))
      throw new Error('掃描期間鏈已改變，請重試。');
    if (old.height === common && batch.length === 0)
      return { common, depth: 0, removed: 0, affected: 0, added: 0 };
    return this.apply(old, common, batch, tip);
  }
  apply(old, common, batch, tip) {
    const db = this.sql;
    db.exec('BEGIN IMMEDIATE');
    try {
      const stale = db.prepare('SELECT invoice FROM events WHERE h>?').all(common);
      const ids = new Set(stale.map((r) => r.invoice));
      db.prepare('DELETE FROM blocks WHERE h>?').run(common);
      const putBlock = db.prepare('INSERT INTO blocks VALUES(?,?,?)');
      const putEvent = db.prepare(`INSERT INTO events VALUES (?,?,?,?,?,?,?,?,?)
        ON CONFLICT(hash,idx) DO NOTHING`);
      for (const b of batch) {
        putBlock.run(b.height, b.hash, b.parent);
        for (const e of b.logs) {
          if (e.hash !== b.hash || e.height !== b.height)
            throw new Error('Event does not match header');
          const row = [e.hash, e.height, e.idx, e.tx, e.id, e.kind, e.merchant, e.amount, e.payer];
          if (putEvent.run(...row).changes === 0) {
            const saved = db
              .prepare(
                'SELECT hash,h,idx,tx,invoice,kind,merchant,amount,payer FROM events WHERE hash=? AND idx=?',
              )
              .get(e.hash, e.idx);
            if (JSON.stringify(Object.values(saved)) !== JSON.stringify(row))
              throw new Error('Conflicting duplicate event');
          }
          ids.add(e.id);
        }
      }
      for (const id of ids) this.rebuild(id);
      const depth = old.height - common;
      if (depth > 0)
        db.prepare(
          'INSERT INTO repairs(common,oldTip,newTip,oldHash,newHash,removed,affected) VALUES (?,?,?,?,?,?,?)',
        ).run(common, old.height, tip.height, old.hash, tip.hash, stale.length, ids.size);
      db.exec('COMMIT');
      return { common, depth, removed: stale.length, affected: ids.size, added: batch.length };
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  // Only invoices touched by either suffix need replay; preserve unaffected rows.
  rebuild(id) {
    const db = this.sql;
    const events = db.prepare('SELECT * FROM events WHERE invoice=? ORDER BY h,idx').all(id);
    let state = null;
    for (const e of events) {
      if (e.kind === 'InvoiceCreated') {
        if (state || !e.merchant || !e.amount || BigInt(e.amount) <= 0n)
          throw new Error('Invalid creation');
        state = {
          merchant: e.merchant,
          amount: e.amount,
          created: e.h,
          status: 'pending',
          payer: null,
        };
      } else {
        if (!state || state.status !== 'pending') throw new Error('Illegal invoice transition');
        if (e.kind === 'InvoicePaid') {
          if (e.merchant !== state.merchant || e.amount !== state.amount || !e.payer)
            throw new Error('Payment mismatch');
          state.status = 'paid';
          state.payer = e.payer;
        } else if (e.kind === 'InvoiceCancelled' && e.merchant === state.merchant) {
          state.status = 'cancelled';
        } else throw new Error('Invalid cancellation');
      }
      state.updated = e.h;
      state.tx = e.tx;
    }
    db.prepare('DELETE FROM orders WHERE id=?').run(id);
    if (state)
      db.prepare('INSERT INTO orders VALUES(?,?,?,?,?,?,?,?)').run(
        id,
        state.amount,
        state.merchant,
        state.status,
        state.payer,
        state.created,
        state.updated,
        state.tx,
      );
  }
}
