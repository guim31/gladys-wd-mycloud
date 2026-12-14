// -----------------------------------------------------------------------------
// The configuration: addresses as typed by users, defaults, a pasted password.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, isComplete, normalizeConfig, parseAddress } from '../src/config.js';

test('addresses as users type them', () => {
  assert.equal(parseAddress('192.0.2.50'), 'http://192.0.2.50');
  assert.equal(parseAddress(' wdmycloud '), 'http://wdmycloud');
  assert.equal(parseAddress('192.0.2.50:8080'), 'http://192.0.2.50:8080');
  assert.equal(parseAddress('https://192.0.2.50/#/dashboard'), 'https://192.0.2.50');
  assert.equal(parseAddress('http://admin:pw@192.0.2.50'), null, 'no credentials in the address');
  assert.equal(parseAddress('ftp://192.0.2.50'), null);
  assert.equal(parseAddress(''), null);
  assert.equal(parseAddress(42), null);
});

test('defaults, and a configuration that is not complete', () => {
  const config = normalizeConfig({});
  assert.equal(config.username, DEFAULT_CONFIG.username);
  assert.equal(config.pollIntervalMs, 120_000);
  assert.equal(config.language, 'fr');
  assert.equal(isComplete(config), false);
  assert.equal(normalizeConfig({ address: 'http://' }).addressInvalid, true);
});

test('a pasted password loses its new lines, not its spaces', () => {
  const config = normalizeConfig({ address: '192.0.2.50', password: ' pass word \n' });
  assert.equal(config.password, ' pass word ');
  assert.equal(isComplete(config), true);
});

test('an unknown interval or language falls back to the default', () => {
  const config = normalizeConfig({ poll_interval: '5', language: 'it' });
  assert.equal(config.pollIntervalMs, 120_000);
  assert.equal(config.language, 'fr');
  assert.equal(normalizeConfig({ poll_interval: 600 }).pollIntervalMs, 600_000);
});
