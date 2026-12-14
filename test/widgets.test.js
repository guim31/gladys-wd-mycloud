// -----------------------------------------------------------------------------
// The `nas` widget: what it shows of a NAS that answers, of one that does not,
// before any configuration, with blocks hidden, within the core budget
// (8 components, 2 texts), and its Refresh button.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { WIDGET_KEY } from '../src/hub.js';
import { MAX_ROWS, rows } from '../src/widgets.js';
import { parseSnapshot } from '../src/wd/model.js';
import { FIXTURES } from './helpers/fakeWd.js';
import { CONFIG, createDevices, createWorld, tick } from './helpers/world.js';

async function content(world, request = {}) {
  const ack = await world.fake.widgetGet(WIDGET_KEY, request);
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  const widget = ack.data.content;
  assert.doesNotThrow(() => validateWidgetContent(widget));
  assert.ok(widget.components.length <= 8, 'eight components at most');
  assert.ok(widget.components.filter((c) => c.type === 'text').length <= 2, 'two texts at most');
  return widget;
}

const types = (widget) => widget.components.map((component) => component.type);

test('a NAS that answers: gauges, hottest disk, rows with the problems first, Refresh', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  world.nas.setVolume('1', { mounted: 0 });
  await tick(world);
  const widget = await content(world, { language: 'fr' });
  assert.deepEqual(types(widget), ['text', 'gauge', 'gauge', 'gauge', 'value', 'status', 'button']);
  assert.equal(widget.components[1].label, 'Espace utilisé');
  assert.equal(widget.components[1].value, 40);
  assert.equal(widget.components[4].value, 41);
  const items = widget.components[5].items;
  assert.equal(items[0].label, 'Volume_1');
  assert.equal(items[0].value, 'Non monté');
  assert.equal(items[1].value, '38 °C');
});

test('the name given in Gladys replaces the name of the NAS', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await createDevices(world);
  world.gladys.devices[0].name = 'NAS du garage';
  const widget = await content(world, { language: 'en' });
  assert.equal(widget.components[0].text, 'NAS du garage');
});

test('every optional block can be hidden; the space used stays', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const widget = await content(world, {
    language: 'en',
    settings: { hide: ['cpu', 'memory', 'temperature', 'list', 'refresh'] },
  });
  assert.deepEqual(types(widget), ['text', 'gauge']);
  assert.equal(widget.components[1].label, 'Space used');
});

test('a NAS that does not answer says so, with the Refresh button', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  world.nas.failure = 'down';
  await tick(world);
  const widget = await content(world, { language: 'de' });
  assert.deepEqual(types(widget), ['text', 'text', 'button']);
  assert.match(widget.components[1].text, /antwortet nicht/);
});

test('not configured: one sentence', async (t) => {
  const world = await createWorld({ config: { language: 'fr' } });
  t.after(() => world.app.stop());
  const widget = await content(world, { language: 'es' });
  assert.deepEqual(types(widget), ['text']);
  assert.match(widget.components[0].text, /Introduzca la dirección/);
});

test('Refresh reads the NAS again; a failure shows in red', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const before = world.nas.requests.length;
  const ok = await world.fake.widgetAction(WIDGET_KEY, 'refresh', {});
  assert.equal(ok.success, true);
  assert.ok(world.nas.requests.length > before);
  world.nas.failure = 'down';
  const failed = await world.fake.widgetAction(WIDGET_KEY, 'refresh', {});
  assert.equal(failed.success, false);
  assert.match(failed.error.fr, /ne répond pas/);
});

test('many disks and volumes: eight rows at most, the rest counted', () => {
  const disk = FIXTURES.sysinfo.match(/<disk id="1">[\s\S]*?<\/disk>/)[0];
  const extra = Array.from({ length: 10 }, (_, i) => disk.replaceAll('"1"', `"${i + 3}"`)).join('');
  const snapshot = parseSnapshot({
    ...FIXTURES,
    sysinfo: FIXTURES.sysinfo.replace('</disks>', `${extra}</disks>`),
  });
  const list = rows(snapshot, 'en');
  assert.equal(list.length, MAX_ROWS);
  assert.match(list.at(-1).value, /^\+\d+$/);
});

test('the content is the same before and after the NAS is added (values, not bindings)', async (t) => {
  const world = await createWorld({ config: { ...CONFIG, language: 'en' } });
  t.after(() => world.app.stop());
  const before = await content(world, { language: 'en' });
  await createDevices(world);
  const after = await content(world, { language: 'en' });
  assert.deepEqual(types(after), types(before));
});

test('Refresh without configuration fails in red', async (t) => {
  const world = await createWorld({ config: { language: 'fr' } });
  t.after(() => world.app.stop());
  const ack = await world.fake.widgetAction(WIDGET_KEY, 'refresh', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /Saisissez/);
});
