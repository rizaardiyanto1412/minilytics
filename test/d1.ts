import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

/** D1 on top of node:sqlite, with the real migrations. */
export function fakeD1() {
  const sql = new DatabaseSync(':memory:');
  for (const f of readdirSync('migrations').sort()) sql.exec(readFileSync(`migrations/${f}`, 'utf8'));
  const prepare = (q: string) => {
    let params: unknown[] = [];
    const stmt = {
      bind: (...p: unknown[]) => ((params = p), stmt),
      first: async () => sql.prepare(q).get(...(params as never[])) ?? null,
      all: async () => ({ results: sql.prepare(q).all(...(params as never[])) }),
      run: async () => sql.prepare(q).run(...(params as never[])),
    };
    return stmt;
  };
  const db = { prepare, batch: (s: { all: () => Promise<unknown> }[]) => Promise.all(s.map((x) => x.all())) } as unknown as D1Database;
  return { sql, db };
}
