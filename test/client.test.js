// -----------------------------------------------------------------------------
// The My Cloud OS client against the fake NAS: both logins, the session kept
// between reads, a session refused then renewed, the pause when the web
// interface takes the admin session over, and every failure kind. The
// password never shows in an error.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ERROR_KINDS, SESSION_PAUSE_MS, WdClient, parseSetCookie } from '../src/wd/client.js';
import { FakeWd, PASSWORD, USERNAME, createNetwork } from './helpers/fakeWd.js';

const ORIGIN = 'http://192.0.2.50';

function setup({
  nas = new FakeWd(),
  password = PASSWORD,
  username = USERNAME,
  url = ORIGIN,
} = {}) {
  const clock = { time: 1_000_000, now: () => clock.time };
  const network = createNetwork({ [ORIGIN]: nas });
  const client = new WdClient({
    url,
    username,
    password,
    request: network.request,
    now: clock.now,
  });
  return { nas, client, clock };
}

const kindOf = async (promise) => {
  try {
    await promise;
  } catch (err) {
    assert.ok(!String(err.message).includes(PASSWORD), 'no password in the error');
    return err.kind;
  }
  return null;
};

test('OS 5: one login, then the session cookie serves every read', async () => {
  const { nas, client } = setup();
  const first = await client.read();
  assert.match(first.sysinfo, /<disk id="1">/);
  assert.match(first.device, /serial_number/);
  assert.match(first.firmware, /<fw>/);
  assert.match(first.resource, /<cpu>/);
  assert.match(first.alerts, /<alerts>/);
  assert.deepEqual(first.errors, {});
  await client.read();
  assert.equal(nas.logins, 1);
  const login = nas.requests.find((r) => r.path === '/nas/v1/auth');
  const body = JSON.parse(login.body);
  assert.equal(body.username, 'admin');
  assert.equal(Buffer.from(body.password, 'base64').toString('utf8'), PASSWORD);
});

test('the user name is sent in lower case, as the web interface does', async () => {
  const { client } = setup({ username: 'Admin' });
  assert.equal(await kindOf(client.read()), null);
});

test('OS 3: the CGI login and its CSRF token when /nas/v1/auth does not exist', async () => {
  const { nas, client } = setup({ nas: new FakeWd({ os: 3 }) });
  const raw = await client.read();
  assert.match(raw.sysinfo, /<vol id="1">/);
  assert.equal(nas.logins, 1);
  assert.ok(nas.requests.some((r) => r.path === '/cgi-bin/login_mgr.cgi'));
});

test('a refused password: 401, or 200 without a session', async () => {
  const wrong = setup({ password: 'nope' });
  assert.equal(await kindOf(wrong.client.read()), ERROR_KINDS.AUTH);
  const silent = setup({ password: 'nope' });
  silent.nas.refusedAs = 200;
  assert.equal(await kindOf(silent.client.read()), ERROR_KINDS.AUTH);
});

for (const expiredAs of ['html', 401, 302]) {
  test(`an expired session (${expiredAs}) is renewed once, then the read goes on`, async () => {
    const { nas, client, clock } = setup();
    nas.expiredAs = expiredAs;
    await client.read();
    clock.time += SESSION_PAUSE_MS + 1;
    nas.takeOver();
    const raw = await client.read();
    assert.match(raw.sysinfo, /<disk/);
    assert.equal(nas.logins, 2);
  });
}

test('a session taken over soon after a login pauses the automatic logins', async () => {
  const { nas, client, clock } = setup();
  await client.read();
  clock.time += 60_000;
  nas.takeOver();
  assert.equal(await kindOf(client.read()), ERROR_KINDS.BUSY);
  assert.equal(nas.logins, 1, 'no login that would throw the user out of the web interface');
  clock.time += 60_000;
  assert.equal(await kindOf(client.read()), ERROR_KINDS.BUSY);
  assert.equal(nas.logins, 1);
  // A request of the user does not wait.
  assert.equal(await kindOf(client.read({ manual: true })), null);
  assert.equal(nas.logins, 2);
  // Otherwise the pause ends on its own.
  nas.takeOver();
  clock.time += SESSION_PAUSE_MS + 1;
  assert.equal(await kindOf(client.read()), null);
});

test('a NAS that only accepts HTTPS says so', async () => {
  const { nas, client } = setup();
  nas.failure = 'https';
  assert.equal(await kindOf(client.read()), ERROR_KINDS.HTTPS);
});

test('another web server at the address is not taken for a My Cloud', async () => {
  const { nas, client } = setup();
  nas.failure = 'not_wd';
  assert.equal(await kindOf(client.read()), ERROR_KINDS.NOT_WD);
});

test('a NAS switched off or silent is unreachable', async () => {
  const { nas, client } = setup();
  nas.failure = 'down';
  assert.equal(await kindOf(client.read()), ERROR_KINDS.UNREACHABLE);
  nas.failure = 'timeout';
  assert.equal(await kindOf(client.read()), ERROR_KINDS.UNREACHABLE);
});

test('a command the firmware lacks leaves its part null, the read goes on', async () => {
  const { nas, client } = setup();
  nas.missingCommands.add('resource');
  nas.missingCommands.add('cgi_get_alert');
  const raw = await client.read();
  assert.equal(raw.resource, null);
  assert.equal(raw.alerts, null);
  assert.deepEqual(Object.keys(raw.errors).sort(), ['alerts', 'resource']);
  assert.match(raw.sysinfo, /<disk/);
});

test('the password and the cookies are not enumerable on the client', () => {
  const { client } = setup();
  assert.ok(!JSON.stringify(client).includes(PASSWORD));
  assert.ok(!Object.keys(client).includes('cookies'));
});

test('Set-Cookie headers are read one by one', () => {
  assert.deepEqual(
    parseSetCookie({ 'set-cookie': ['PHPSESSID=abc; path=/', 'WD-CSRF-TOKEN=x=y; HttpOnly'] }),
    { PHPSESSID: 'abc', 'WD-CSRF-TOKEN': 'x=y' },
  );
  assert.deepEqual(parseSetCookie({}), {});
});

test('a wrong password answered with an anonymous cookie is a refused password', async () => {
  const { nas, client } = setup({ password: 'nope' });
  nas.refusedAs = 'anonymous';
  assert.equal(await kindOf(client.read()), ERROR_KINDS.AUTH);
  assert.equal(await kindOf(client.read({ manual: true })), ERROR_KINDS.AUTH);
});

test('an optional command answering an HTML page is not a lost session', async () => {
  const { nas, client } = setup();
  await client.read();
  nas.htmlCommands.add('cgi_get_alert');
  const raw = await client.read();
  assert.equal(raw.alerts, null);
  assert.match(raw.errors.alerts, /not XML/);
  assert.equal(nas.logins, 1);
});
