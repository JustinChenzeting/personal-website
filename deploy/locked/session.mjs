import {DurableObject} from 'cloudflare:workers';

const utf8 = new TextEncoder();
const bytes = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
const tokenHash = token => crypto.subtle.digest('SHA-256', utf8.encode(token));
const minute = 60_000;
const sessionCeiling = 45 * 24 * 60 * minute;

// The verifier lives only in a Worker secret. A missing secret cannot open a session.
async function matches(password, verifier) {
  const [salt, digest] = verifier.split('.');
  const input = await crypto.subtle.importKey('raw', utf8.encode(password), 'PBKDF2', false, ['deriveBits']);
  const value = await crypto.subtle.deriveBits({
    name:'PBKDF2', hash:'SHA-256', salt:bytes(salt), iterations:100000,
  }, input, 256);
  return crypto.subtle.timingSafeEqual(value, bytes(digest));
}

// One SQLite-backed object per gate. No IP addresses, passwords or raw cookies
// are written to storage. A successful lock invalidates even a copied cookie.
export class Sessions extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS access (hash BLOB PRIMARY KEY, expires INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS attempts (at INTEGER NOT NULL)');
  }

  async unlock(password) {
    if (!this.env.READER_VERIFIER) return {status:503};
    // Bound attempts across locations as well as the per-client edge limit.
    // Reserve a slot before verification so concurrent requests count.
    const now = Date.now();
    const window = 60 * minute;
    this.sql.exec('DELETE FROM attempts WHERE at <= ?', now - window);
    const {total,first} = this.sql.exec('SELECT COUNT(*) AS total, MIN(at) AS first FROM attempts').one();
    if (total >= 30) return {status:429, retry:Math.max(1, Math.ceil((first + window - now)/1000))};
    const {id} = this.sql.exec('INSERT INTO attempts VALUES (?) RETURNING rowid AS id', now).one();
    if (!(await matches(password, this.env.READER_VERIFIER))) return {status:401};
    this.sql.exec('DELETE FROM attempts WHERE rowid = ?', id);
    const token = crypto.randomUUID() + crypto.randomUUID();
    const hash = await tokenHash(token);
    this.sql.exec('DELETE FROM access WHERE expires <= ?', now);
    this.sql.exec('INSERT INTO access VALUES (?, ?)', hash, now + sessionCeiling);
    return {status:200, token};
  }

  async active(token) {
    const hash = await tokenHash(token);
    return this.sql.exec('SELECT 1 FROM access WHERE hash = ? AND expires > ?', hash, Date.now()).toArray().length === 1;
  }

  async lock(token) {
    this.sql.exec('DELETE FROM access WHERE hash = ?', await tokenHash(token));
  }
}
