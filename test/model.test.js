// -----------------------------------------------------------------------------
// From the XML answers to the snapshot: the fixtures (test/fixtures/wd/),
// the states of the disks and volumes, the level of the alerts, and a
// firmware that gives less.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DISK_STATES,
  alertLevel,
  diskState,
  itemKey,
  parseSnapshot,
  volumeState,
} from '../src/wd/model.js';
import { elements, isXml, text } from '../src/wd/xml.js';
import { FIXTURES } from './helpers/fakeWd.js';

const full = () => parseSnapshot({ ...FIXTURES, errors: {} });

test('the fixtures give the NAS, its disks, its volume and its alerts', () => {
  const s = full();
  assert.equal(s.serial, 'WXTEST000001');
  assert.equal(s.name, 'MyCloudEX2Ultra');
  assert.equal(s.description, 'WD My Cloud EX2 Ultra');
  assert.equal(s.firmware, '5.31.108');
  assert.equal(Math.round(s.usedPercent), 40);
  assert.equal(Math.round(s.freePercent), 60);
  assert.equal(s.cpu, 12);
  assert.equal(Math.round(s.memory), 70);
  assert.equal(s.maxTemperature, 41);
  assert.deepEqual(
    s.disks.map((d) => [d.bay, d.key, d.state, d.temperature, d.model]),
    [
      ['1', '1', 'healthy', 38, 'WDC WD40EFPX-68C6CN0'],
      ['2', '2', 'healthy', 41, 'WDC WD40EFPX-68C6CN0'],
    ],
  );
  assert.deepEqual(
    s.volumes.map((v) => [v.key, v.label, v.state]),
    [['1', 'Volume_1', 'mounted']],
  );
  assert.deepEqual(s.alerts, [
    {
      id: '17|2003|1765000000',
      code: '2003',
      level: 'info',
      message: 'Firmware Update Successful',
      description: 'The firmware was successfully updated to version 5.31.108.',
    },
  ]);
});

test('the worst flag of a disk wins', () => {
  const ok = { connected: true, failed: false, healthy: true, overTemp: false, sleep: false };
  assert.equal(diskState(ok), 'healthy');
  assert.equal(diskState({ ...ok, sleep: true }), 'sleeping');
  assert.equal(diskState({ ...ok, overTemp: true }), 'hot');
  assert.equal(diskState({ ...ok, healthy: false, overTemp: true }), 'unhealthy');
  assert.equal(diskState({ ...ok, connected: false }), 'missing');
  assert.equal(diskState({ ...ok, failed: true, connected: false }), 'failed');
  assert.equal(diskState({}), 'healthy', 'missing flags are no alarm');
  assert.ok(DISK_STATES.failed.severity > DISK_STATES.hot.severity);
});

test('a volume is mounted, locked or not mounted', () => {
  assert.equal(volumeState({ mounted: true, encrypted: false, unlocked: true }), 'mounted');
  assert.equal(volumeState({ mounted: false, encrypted: true, unlocked: false }), 'locked');
  assert.equal(volumeState({ mounted: false, encrypted: false, unlocked: true }), 'unmounted');
});

test('the level of an alert: its word, else the first digit of its code', () => {
  assert.equal(alertLevel('Critical', '1001'), 'critical');
  assert.equal(alertLevel('warning', ''), 'warning');
  assert.equal(alertLevel('2', '0003'), 'critical');
  assert.equal(alertLevel('', '1001'), 'warning');
  assert.equal(alertLevel('', '2003'), 'info');
  assert.equal(alertLevel(null, 'x'), 'info');
});

test('a sleeping disk reports no temperature instead of 0 °C', () => {
  const sysinfo = FIXTURES.sysinfo.replace('<temp>38</temp>', '<temp>0</temp>');
  const s = parseSnapshot({ ...FIXTURES, sysinfo });
  assert.equal(s.disks[0].temperature, null);
  assert.equal(s.maxTemperature, 41);
});

test('a firmware that gives only the storage', () => {
  const s = parseSnapshot({
    sysinfo: FIXTURES.sysinfo.replace(/<total_used_size>[^<]*<\/total_used_size>/, ''),
    device: null,
    firmware: null,
    resource: null,
    alerts: null,
  });
  assert.equal(s.serial, null);
  assert.equal(s.cpu, null);
  assert.equal(s.memory, null);
  assert.equal(s.firmware, null);
  assert.equal(s.alerts, null);
  // total - unused, when the used size is missing.
  assert.equal(Math.round(s.usedPercent), 40);
  assert.deepEqual(s.errors, {});
});

test('no storage at all: no percentage, no disk, no crash', () => {
  const s = parseSnapshot({
    sysinfo: '<config></config>',
    device: null,
    firmware: null,
    resource: null,
    alerts: null,
  });
  assert.equal(s.usedPercent, null);
  assert.deepEqual(s.disks, []);
  assert.deepEqual(s.volumes, []);
  assert.equal(s.maxTemperature, null);
});

test('the XML reader decodes entities and tells XML from the login page', () => {
  assert.equal(text('<a><name>Tom &amp; Jerry&#39;s</name></a>', 'name'), "Tom & Jerry's");
  assert.equal(text('<a><oled/></a>', 'oled'), '');
  assert.equal(text('<a></a>', 'name'), null);
  assert.deepEqual(
    elements('<disks><disk id="1"><t>1</t></disk><disk id="2"><t>2</t></disk></disks>', 'disk').map(
      (e) => e.attributes.id,
    ),
    ['1', '2'],
  );
  assert.equal(isXml('<?xml version="1.0"?><config/>'), true);
  assert.equal(isXml('<!DOCTYPE html><html></html>'), false);
  assert.equal(isXml('{}'), false);
});

test('item keys are safe in an external id', () => {
  assert.equal(itemKey('1'), '1');
  assert.match(itemKey('Bay 1:a'), /^h[0-9a-f]{12}$/);
});

test('CDATA sections are read as text', () => {
  const device =
    '<config><serial_number><![CDATA[WX1]]></serial_number><name><![CDATA[My <NAS>]]></name></config>';
  const s = parseSnapshot({ ...FIXTURES, device });
  assert.equal(s.serial, 'WX1');
  assert.equal(s.name, 'My <NAS>');
});

test('an empty bay listed without model nor size is left out', () => {
  const empty = '<disk id="3"><connected>0</connected><model></model><size>0</size></disk>';
  const s = parseSnapshot({
    ...FIXTURES,
    sysinfo: FIXTURES.sysinfo.replace('</disks>', `${empty}</disks>`),
  });
  assert.deepEqual(
    s.disks.map((d) => d.bay),
    ['1', '2'],
  );
});
