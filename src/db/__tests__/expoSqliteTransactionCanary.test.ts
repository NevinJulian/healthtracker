/**
 * Canary for the sql.js adapter's withTransactionAsync.
 *
 * The adapter copies expo-sqlite's method statement for statement, so the
 * suites reproduce the real overlap behaviour: a second transaction's failed
 * BEGIN runs ROLLBACK, which rolls back the first. The database.ts write queue
 * exists because of that.
 *
 * If an expo-sqlite upgrade changes the method, the adapter stops being
 * faithful and the overlap tests stop meaning anything. This pins the method
 * body in both the build output Metro bundles (package.json "main") and the
 * TypeScript source. If it fails, update the adapter to match first, and only
 * then the expected body here.
 *
 * Pure file read, no sql.js/WASM.
 */

import fs from 'fs';
import path from 'path';

// Not require.resolve('expo-sqlite/...'): jest.config.js's moduleNameMapper
// sends every 'expo-sqlite(/.*)?' request to __mocks__/expo-sqlite.js.
const EXPO_SQLITE_DIR = path.join(__dirname, '..', '..', '..', 'node_modules', 'expo-sqlite');

/** Extracts `withTransactionAsync(task...) { ... }` and collapses whitespace. */
function extractMethodBody(source: string): string {
  const start = source.search(/async withTransactionAsync\(task[^)]*\)[^{]*\{/);
  if (start < 0) throw new Error('withTransactionAsync not found');
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') {
      depth--;
      if (depth === 0) return source.slice(open, i + 1).replace(/\s+/g, ' ');
    }
  }
  throw new Error('unbalanced braces in withTransactionAsync');
}

const EXPECTED_BODY =
  "{ try { await this.execAsync('BEGIN'); await task(); await this.execAsync('COMMIT'); } " +
  "catch (e) { try { await this.execAsync('ROLLBACK'); } catch { " +
  '// SQLite may already have rolled back (for example, after an interrupted write). ' +
  '// Preserve the original error if rollback also fails. } throw e; } }';

describe('expo-sqlite withTransactionAsync canary (#369)', () => {
  it.each([['build/SQLiteDatabase.js'], ['src/SQLiteDatabase.ts']])(
    '%s still has the bare BEGIN-inside-try / ROLLBACK-in-catch body the adapter mirrors',
    (relPath) => {
      const source = fs.readFileSync(path.join(EXPO_SQLITE_DIR, relPath), 'utf8');
      expect(extractMethodBody(source)).toBe(EXPECTED_BODY);
    }
  );
});
