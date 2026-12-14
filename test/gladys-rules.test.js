// -----------------------------------------------------------------------------
// Conformity with the Gladys core, on the device discovered from the My Cloud
// fixtures (the NAS, one volume, two disks), from a four-bay NAS with a
// locked volume, and from a NAS whose firmware gives less (no identity, no
// load, no firmware, no alerts), in every feature-name language.
//
// The table (test/fixtures/gladys-feature-table.json) is extracted from the
// core code: a category/type couple missing there shows as "undefined" or
// without icon in Gladys, a poll frequency outside its list is a 400 on
// discovery, a feature without min/max is a 422 on "Add to Gladys".
// Do not loosen this test to make it pass: fix the integration.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { FakeWd } from './helpers/fakeWd.js';
import { CONFIG, createWorld } from './helpers/world.js';

const table = JSON.parse(
  await readFile(new URL('./fixtures/gladys-feature-table.json', import.meta.url), 'utf8'),
);

/** A NAS whose firmware answers the storage only. */
function sparseNas() {
  const nas = new FakeWd();
  for (const command of ['cgi_get_device_info', 'get_firm_v_xml', 'resource', 'cgi_get_alert']) {
    nas.missingCommands.add(command);
  }
  return nas;
}

/** A four-bay NAS, a disk asleep, a second volume encrypted and locked. */
function bigNas() {
  const nas = new FakeWd();
  const disk = nas.xml.sysinfo.match(/<disk id="2">[\s\S]*?<\/disk>/)[0];
  const vol = nas.xml.sysinfo.match(/<vol id="1">[\s\S]*?<\/vol>/)[0];
  nas.xml.sysinfo = nas.xml.sysinfo
    .replace('</disks>', `${disk.replaceAll('"2"', '"3"')}${disk.replaceAll('"2"', '"4"')}</disks>`)
    .replace(
      '</vols>',
      `${vol
        .replace('"1"', '"2"')
        .replace(/Volume_1/g, 'Very long volume label for backups')
        .replace('<encrypted>0', '<encrypted>1')
        .replace('<unlocked>1', '<unlocked>0')}</vols>`,
    );
  nas.setDisk('4', { sleep: 1, temp: 0 });
  return nas;
}

async function discover(language, nas) {
  const world = await createWorld({ nas, config: { ...CONFIG, language } });
  await world.app.stop();
  return world.fake.discoveredDevices;
}

const scenarios = [
  { label: 'full NAS, English names', language: 'en', nas: () => new FakeWd(), min: 1 },
  { label: 'full NAS, French names', language: 'fr', nas: () => new FakeWd(), min: 1 },
  { label: 'four bays, German names', language: 'de', nas: bigNas, min: 1 },
  { label: 'four bays, Spanish names', language: 'es', nas: bigNas, min: 1 },
  { label: 'sparse NAS, French names', language: 'fr', nas: sparseNas, min: 1 },
];

for (const scenario of scenarios) {
  test(`every discovered device follows the Gladys rules (${scenario.label})`, async () => {
    const devices = await discover(scenario.language, scenario.nas());
    assert.ok(
      devices.length >= scenario.min,
      `expected the fixture devices, got ${devices.length}`,
    );
    assert.equal(
      new Set(devices.map((device) => device.external_id)).size,
      devices.length,
      'unique device external ids',
    );
    const allFeatureIds = new Set();

    for (const device of devices) {
      const where = device.name;

      // should_poll: true if and only if poll_frequency is provided, in ms.
      if (device.poll_frequency === undefined) {
        assert.notEqual(device.should_poll, true, `${where}: should_poll without poll_frequency`);
      } else {
        assert.equal(device.should_poll, true, `${where}: poll_frequency without should_poll`);
        assert.ok(
          table.poll_frequencies_ms.includes(device.poll_frequency),
          `${where}: poll_frequency ${device.poll_frequency} is not one of ${table.poll_frequencies_ms}`,
        );
      }

      assert.ok(device.features.length > 0, `${where}: no feature`);
      const names = new Set();
      for (const feature of device.features) {
        const at = `${where} / ${feature.name}`;
        const pair = table.pairs[`${feature.category}/${feature.type}`];
        assert.ok(pair, `${at}: ${feature.category}/${feature.type} is not a couple Gladys knows`);
        assert.ok(
          pair.label_en && pair.label_fr && pair.icon,
          `${at}: couple without label or icon`,
        );

        assert.equal(typeof feature.min, 'number', `${at}: min must be a number`);
        assert.equal(typeof feature.max, 'number', `${at}: max must be a number`);
        assert.ok(
          Number.isFinite(feature.min) && Number.isFinite(feature.max),
          `${at}: finite min/max`,
        );
        assert.ok(feature.min <= feature.max, `${at}: min > max`);
        assert.equal(typeof feature.read_only, 'boolean', `${at}: read_only must be a boolean`);
        assert.equal(
          typeof feature.has_feedback,
          'boolean',
          `${at}: has_feedback must be a boolean`,
        );
        if (feature.unit !== undefined) {
          assert.ok(table.units.includes(feature.unit), `${at}: unknown unit ${feature.unit}`);
          const allowed = table.units_by_category[feature.category];
          if (allowed) {
            assert.ok(
              allowed.includes(feature.unit),
              `${at}: unit ${feature.unit} is not one of the ${feature.category} units`,
            );
          }
        }

        assert.ok(!allFeatureIds.has(feature.external_id), `${at}: duplicate external_id`);
        allFeatureIds.add(feature.external_id);
        assert.ok(!names.has(feature.name), `${at}: duplicate feature name on the device`);
        names.add(feature.name);
      }
    }
  });
}

test('the states published for those devices fit their features', async () => {
  const world = await createWorld();
  for (const device of world.fake.discoveredDevices) {
    await world.fake.deviceCreated(device);
  }
  const features = new Map(
    world.fake.discoveredDevices.flatMap((device) =>
      device.features.map((feature) => [feature.external_id, feature]),
    ),
  );
  assert.ok(world.fake.states.length >= 14);
  for (const state of world.fake.states) {
    const feature = features.get(state.device_feature_external_id);
    assert.ok(feature, `${state.device_feature_external_id} is a published feature`);
    if (feature.category === 'text') {
      assert.equal(typeof state.text, 'string');
      assert.ok(state.text.trim().length > 0, 'a text state is never empty');
    } else {
      assert.equal(typeof state.state, 'number');
      assert.ok(
        state.state >= feature.min && state.state <= feature.max,
        `${feature.name}: ${state.state} within [${feature.min}, ${feature.max}]`,
      );
    }
  }
  await world.app.stop();
});
