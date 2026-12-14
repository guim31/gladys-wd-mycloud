// -----------------------------------------------------------------------------
// The hub against the SDK's fake Gladys and the fake NAS: discovery, states
// sent only for the NAS the user added and all of them again on creation, the
// scene events (disk, volume, NAS alert, unreachable) without repetition
// across a restart, the timer of the container (no onPoll), a refused password
// not retried on the timer, and the "Test the connection" action.
// -----------------------------------------------------------------------------

import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { TRIGGERS, WIDGET_KEY } from '../src/hub.js';
import { FakeWd, PASSWORD } from './helpers/fakeWd.js';
import { CONFIG, createDevices, createWorld, deviceId, featureId, tick } from './helpers/world.js';

const stateOf = (world, key) =>
  world.fake.states
    .filter((s) => s.device_feature_external_id === featureId(world.gladys, key))
    .at(-1);
const events = (world, key) => world.fake.sceneEvents.filter((e) => e.key === key);

test('the NAS is proposed in the Discovery tab, nothing is sent before it is added', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  assert.equal(world.fake.discoveredDevices.length, 1);
  const [device] = world.fake.discoveredDevices;
  assert.equal(device.external_id, deviceId(world.gladys));
  assert.equal(device.name, 'MyCloudEX2Ultra');
  assert.equal(device.model, 'WD My Cloud EX2 Ultra');
  assert.equal(device.should_poll, false);
  assert.equal(world.fake.states.length, 0);
  assert.equal(world.fake.connectionStatus.connected, true);
});

test('adding the NAS sends every state, then only the changes', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const refreshes = [];
  const original = world.gladys.requestWidgetRefresh.bind(world.gladys);
  world.gladys.requestWidgetRefresh = (key) => {
    refreshes.push(key);
    return original(key);
  };
  await createDevices(world);
  assert.equal(world.fake.states.length, 14);
  assert.equal(stateOf(world, 'used_percent').state, 40);
  assert.equal(stateOf(world, 'disk2_temperature').state, 41);
  assert.equal(stateOf(world, 'disk1_state').text, 'Healthy');
  assert.equal(stateOf(world, 'volume1_alert').state, 0);
  assert.ok(refreshes.includes(WIDGET_KEY), 'the widget is refreshed on creation');

  const before = world.fake.states.length;
  await tick(world);
  assert.equal(world.fake.states.length, before, 'nothing changed, nothing sent');
  world.nas.setCpu(55);
  await tick(world);
  assert.equal(world.fake.states.length, before + 1);
  assert.equal(stateOf(world, 'cpu').state, 55);
});

test('a disk getting worse fires disk_problem once, and again if it gets worse', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await createDevices(world);
  world.nas.setDisk('2', { over_temp: 1, temp: 58 });
  await tick(world);
  await tick(world);
  assert.equal(events(world, TRIGGERS.DISK).length, 1);
  assert.deepEqual(events(world, TRIGGERS.DISK)[0].data, {
    nas_name: 'MyCloudEX2Ultra',
    bay: '2',
    disk_name: 'Disk 2',
    model: 'WDC WD40EFPX-68C6CN0',
    state: 'Too hot',
    temperature: 58,
  });
  assert.equal(stateOf(world, 'disk2_alert').state, 1);
  assert.equal(stateOf(world, 'disk2_state').text, 'Too hot');
  world.nas.setDisk('2', { failed: 1 });
  await tick(world);
  assert.equal(events(world, TRIGGERS.DISK).length, 2);
  assert.equal(events(world, TRIGGERS.DISK)[1].data.state, 'Failed');
  // Better is no news; healthy re-arms.
  world.nas.setDisk('2', { failed: 0 });
  await tick(world);
  world.nas.setDisk('2', { over_temp: 0 });
  await tick(world);
  world.nas.setDisk('2', { healthy: 0 });
  await tick(world);
  assert.equal(events(world, TRIGGERS.DISK).length, 3);
  assert.equal(events(world, TRIGGERS.DISK)[2].data.state, 'Unhealthy');
});

test('a volume no longer mounted fires volume_problem', async (t) => {
  const world = await createWorld({ config: { ...CONFIG, language: 'fr' } });
  t.after(() => world.app.stop());
  await createDevices(world);
  world.nas.setVolume('1', { mounted: 0 });
  await tick(world);
  assert.deepEqual(
    events(world, TRIGGERS.VOLUME).map((e) => e.data),
    [{ nas_name: 'MyCloudEX2Ultra', volume_name: 'Volume_1', state: 'Non monté' }],
  );
  assert.equal(stateOf(world, 'volume1_state').text, 'Non monté');
  assert.equal(stateOf(world, 'volume1_alert').state, 1);
});

test('a new alert of the NAS fires nas_alert once; those already there at start do not', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  assert.equal(events(world, TRIGGERS.ALERT).length, 0);
  world.nas.addAlert({ code: '0003', seq: 18, msg: 'Fan not working', desc: 'Fan &amp; cooling' });
  await tick(world);
  await tick(world);
  assert.deepEqual(
    events(world, TRIGGERS.ALERT).map((e) => e.data),
    [
      {
        level: 'critical',
        nas_name: 'MyCloudEX2Ultra',
        level_name: 'Critical',
        message: 'Fan not working',
        description: 'Fan & cooling',
        code: '0003',
      },
    ],
  );
});

test('a restart neither repeats nor misses an event', async () => {
  const nas = new FakeWd();
  const first = await createWorld({ nas });
  nas.setDisk('1', { over_temp: 1 });
  await tick(first);
  await first.app.stop();
  assert.equal(events(first, TRIGGERS.DISK).length, 1);

  const second = await createWorld({ nas, dataDir: first.dataDir });
  await tick(second);
  assert.equal(events(second, TRIGGERS.DISK).length, 0, 'the same state is not news');
  nas.addAlert({ code: '1001', seq: 19, msg: 'Volume usage is above 95%' });
  nas.setDisk('1', { failed: 1 });
  await tick(second);
  assert.equal(events(second, TRIGGERS.DISK).length, 1);
  assert.equal(events(second, TRIGGERS.ALERT).length, 1);
  assert.equal(events(second, TRIGGERS.ALERT)[0].data.level, 'warning');
  await second.app.stop();
});

test('a NAS silent twice in a row: offline, nas_unreachable once, then back', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await createDevices(world);
  world.nas.failure = 'down';
  await tick(world);
  assert.equal(events(world, TRIGGERS.UNREACHABLE).length, 0, 'one miss is a blip');
  assert.equal(stateOf(world, 'online').state, 1);
  await tick(world);
  await tick(world);
  assert.equal(events(world, TRIGGERS.UNREACHABLE).length, 1);
  assert.equal(events(world, TRIGGERS.UNREACHABLE)[0].data.nas_name, 'MyCloudEX2Ultra');
  assert.equal(stateOf(world, 'online').state, 0);
  assert.equal(world.fake.transports.at(-1).transport, 'unreachable');
  world.nas.failure = null;
  await tick(world);
  assert.equal(stateOf(world, 'online').state, 1);
  assert.equal(world.fake.transports.at(-1).transport, 'local');
});

test('a refused password is not retried on the timer, only on request', async (t) => {
  const world = await createWorld({ config: { ...CONFIG, password: 'wrong' } });
  t.after(() => world.app.stop());
  assert.equal(world.nas.logins, 0);
  const attempts = () => world.nas.requests.filter((r) => r.path === '/nas/v1/auth').length;
  const first = attempts();
  await tick(world);
  await tick(world);
  assert.equal(attempts(), first);
  const ack = await world.fake.action('test_connection', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /mot de passe refusé/);
  assert.equal(attempts(), first + 1);
  // Fixed in the configuration: read at once.
  await world.fake.configUpdated({ ...CONFIG, password: PASSWORD });
  assert.equal(world.fake.discoveredDevices.length, 1);
});

test('"Test the connection": the report in green, a failure in red', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const ok = await world.fake.action('test_connection', {});
  assert.equal(ok.success, true);
  assert.match(ok.data.message.fr, /MyCloudEX2Ultra : connecté, .*2 disque\(s\)/);
  world.nas.failure = 'down';
  const down = await world.fake.action('test_connection', {});
  assert.equal(down.success, false);
  assert.match(down.error.en, /does not answer/);
  for (const language of ['en', 'fr', 'de', 'es']) {
    assert.ok(down.error[language]);
  }
});

test('"Test the connection" without configuration fails in red', async (t) => {
  const world = await createWorld({ config: { language: 'fr' } });
  t.after(() => world.app.stop());
  const ack = await world.fake.action('test_connection', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /Saisissez l'adresse du NAS/);
});

test('the container reads the NAS on its own timer, without onPoll', async (t) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => mock.timers.reset());
  const world = await createWorld({ timers: true });
  t.after(() => world.app.stop());
  await createDevices(world);
  world.nas.setCpu(77);
  mock.timers.tick(120_000);
  // Let the read resolve.
  for (let i = 0; i < 50; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(stateOf(world, 'cpu').state, 77);
});

test('the connection status says what is wrong, in four languages', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  world.nas.failure = 'https';
  await tick(world);
  const status = world.app.hub.connectionStatus();
  assert.equal(status.connected, false);
  assert.match(status.message.fr, /https:\/\//);
  assert.deepEqual(Object.keys(status.message), ['en', 'fr', 'de', 'es']);
});

test('a refused password sets the NAS offline', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await createDevices(world);
  await world.fake.configUpdated({ ...CONFIG, password: 'wrong' });
  assert.equal(stateOf(world, 'online').state, 0);
});

test('an optional read that fails once does not change the device', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const before = JSON.stringify(world.fake.discoveredDevices);
  world.nas.missingCommands.add('resource');
  world.nas.missingCommands.add('get_firm_v_xml');
  await world.app.hub.rediscover();
  assert.equal(JSON.stringify(world.fake.discoveredDevices), before);
});

test('a new configuration during a read reads the NAS anew', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const inFlight = world.app.hub.poll();
  await world.fake.configUpdated({ ...CONFIG, username: 'Admin' });
  await inFlight;
  assert.ok(world.app.hub.snapshot, 'the new client read the NAS');
  assert.equal(world.fake.connectionStatus.connected, true);
});

test('a NAS added under its stand-in id keeps it when the serial shows up', async (t) => {
  const nas = new FakeWd();
  nas.missingCommands.add('cgi_get_device_info');
  const world = await createWorld({ nas });
  t.after(() => world.app.stop());
  await createDevices(world);
  const standIn = world.fake.discoveredDevices[0].external_id;
  assert.match(standIn, /:h[0-9a-f]{12}$/);
  nas.missingCommands.delete('cgi_get_device_info');
  await world.app.hub.rediscover();
  assert.equal(world.fake.discoveredDevices[0].external_id, standIn);
});
