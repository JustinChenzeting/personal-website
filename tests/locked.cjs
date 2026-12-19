// A local integration check. Run with a disposable password against wrangler dev.
const assert = require('node:assert/strict');
const test = require('node:test');
const base = new URL(process.argv[2]);
assert.equal(base.hostname, '127.0.0.1');
assert(base.pathname.endsWith('/'));
const asset = process.argv[3];
const get = (path, cookie = '') => fetch(new URL(path, base), {headers:{cookie}, redirect:'manual'});

test('the gate is uncacheable and direct private files stay closed', async () => {
  const response = await get('');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.match(response.headers.get('x-robots-tag'), /noindex/);
  assert.match(await response.text(), /type="password"/);
  const file = await get(asset);
  assert.equal(file.status, 404);
  assert.match(file.headers.get('cache-control'), /no-store/);
});

function post(path, data, cookie = '', origin = base.origin) {
  return fetch(new URL(path, base), {
    method:'POST', headers:{origin, cookie}, redirect:'manual', body:new URLSearchParams(data),
  });
}

test('only a valid same-origin login opens a browser session, and lock revokes it', async () => {
  const password = process.env.LOCKED_TEST_PASSWORD || 'local-fixture';
  const other = await post('unlock', {password}, '', 'https://example.invalid');
  assert.equal(other.status, 403);
  const wrong = await post('unlock', {password:'invalid'});
  assert.equal(wrong.headers.get('set-cookie'), null);
  assert.match(await wrong.text(), /aria-invalid="true"/);
  const access = await post('unlock', {password});
  assert.equal(access.status, 303);
  const header = access.headers.get('set-cookie');
  assert.match(header, /HttpOnly/i);
  assert.match(header, /SameSite=Strict/i);
  assert.doesNotMatch(header, /Expires|Max-Age/i);
  const cookie = header.split(';')[0];
  assert.equal((await get(asset,cookie)).status, 200);
  assert.doesNotMatch(await (await get('',cookie)).text(), /type="password"/);
  assert.equal((await post('lock', {},cookie)).status, 303);
  assert.equal((await get(asset,cookie)).status, 404);
});

// Use with a fresh local state, separately from the browser smoke check.
test('repeated wrong passwords are throttled', {skip:!process.env.TEST_THROTTLE}, async () => {
  let response;
  for (let i = 0; i < 7; ++i) {
    response = await post('unlock', {password:'invalid'});
    assert.equal(response.headers.get('set-cookie'), null);
  }
  assert.equal(response.status, 429);
  assert.ok(Number(response.headers.get('retry-after')) > 0);
});
