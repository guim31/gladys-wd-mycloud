// -----------------------------------------------------------------------------
// The XML answers of My Cloud OS (src/wd/client.js), turned into one plain
// snapshot the rest of the code reads: no string numbers, no field that may or
// may not exist.
//
// Element names are those J-shw/wdnas_client (MIT) reads on a My Cloud EX2
// Ultra (OS 5.31) and a My Cloud Mirror (OS 2.x/3.x):
//
//   /xml/sysinfo.xml   <disk id="1"> name, connected, vendor, model, rev, sn,
//                      size, failed, healthy, removable, over_temp, temp, sleep
//                      <vol id="1"> name, label, encrypted, unlocked, mounted, size
//                      total_size, total_used_size, total_unused_size
//   cgi_get_device_info  serial_number, name, description
//   get_firm_v_xml       fw
//   resource             cpu ("12%"), mem_total, mem_free
//   cgi_get_alert        <alerts> code, seq_num, level, msg, desc, time (one per alert)
//
// A missing element leaves its field null: a firmware that gives less shows
// less, it does not fail.
// -----------------------------------------------------------------------------

import { createHash } from 'node:crypto';
import { elements, text } from './xml.js';

/** A number from the text of an element ("38", "12%", " 4000787030016 "); null otherwise. */
export function num(value) {
  if (typeof value !== 'string') {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }
  const cleaned = value.trim().replace(/%$/, '').trim();
  if (cleaned === '') {
    return null;
  }
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

/** A 0/1 flag; null when absent or unreadable. */
const flag = (value) => {
  const n = num(value);
  return n === null ? null : n !== 0;
};

const str = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);

const clampPercent = (value) =>
  value === null || !Number.isFinite(value) ? null : Math.min(100, Math.max(0, value));

// A disk reading 0 °C is a disk asleep or a firmware without the value.
const celsius = (value) => {
  const n = num(value);
  return n === null || n <= 0 || n > 120 ? null : n;
};

/** A platform id part from an id the NAS gives: as is when safe, hashed otherwise. */
export function itemKey(id) {
  const value = String(id ?? '');
  if (/^[A-Za-z0-9_-]{1,32}$/.test(value)) {
    return value;
  }
  return `h${createHash('sha1').update(value).digest('hex').slice(0, 12)}`;
}

// --- States ---------------------------------------------------------------------

// Disk states, by increasing severity; `alert` marks the ones a scene hears.
export const DISK_STATES = Object.freeze({
  healthy: { severity: 0, alert: false },
  sleeping: { severity: 0, alert: false },
  hot: { severity: 1, alert: true },
  missing: { severity: 2, alert: true },
  unhealthy: { severity: 2, alert: true },
  failed: { severity: 3, alert: true },
});

// Volume states, by increasing severity.
export const VOLUME_STATES = Object.freeze({
  mounted: { severity: 0, alert: false },
  locked: { severity: 1, alert: true },
  unmounted: { severity: 2, alert: true },
});

export const ALERT_LEVELS = Object.freeze(['critical', 'warning', 'info']);

/** The state of a disk from its flags: the worst one wins. */
export function diskState({ connected, failed, healthy, overTemp, sleep }) {
  if (failed === true) {
    return 'failed';
  }
  if (connected === false) {
    return 'missing';
  }
  if (healthy === false) {
    return 'unhealthy';
  }
  if (overTemp === true) {
    return 'hot';
  }
  return sleep === true ? 'sleeping' : 'healthy';
}

/** The state of a volume from its flags. */
export function volumeState({ mounted, encrypted, unlocked }) {
  if (encrypted === true && unlocked === false) {
    return 'locked';
  }
  return mounted === false ? 'unmounted' : 'mounted';
}

/**
 * The level of an alert: its `level` text when it names one, else the first
 * digit of its code, the numbering of the My Cloud alert list (0xxx critical,
 * 1xxx warning, 2xxx information). Information when nothing tells.
 */
export function alertLevel(level, code) {
  const word = String(level ?? '').toLowerCase();
  if (word.includes('crit')) {
    return 'critical';
  }
  if (word.includes('warn')) {
    return 'warning';
  }
  if (word.includes('info')) {
    return 'info';
  }
  const digits = String(code ?? '').trim();
  if (/^\d{4}$/.test(digits)) {
    return { 0: 'critical', 1: 'warning' }[digits[0]] ?? 'info';
  }
  return 'info';
}

function parseDisks(xml) {
  return (
    elements(xml, 'disk')
      // An empty bay some firmwares list: not connected, no model, no size.
      .filter(
        ({ inner }) =>
          !(
            flag(text(inner, 'connected')) === false &&
            !str(text(inner, 'model')) &&
            !num(text(inner, 'size'))
          ),
      )
      .map(({ attributes, inner }, index) => {
        const bay = attributes.id ?? String(index + 1);
        const flags = {
          connected: flag(text(inner, 'connected')),
          failed: flag(text(inner, 'failed')),
          healthy: flag(text(inner, 'healthy')),
          overTemp: flag(text(inner, 'over_temp')),
          sleep: flag(text(inner, 'sleep')),
        };
        return {
          key: itemKey(bay),
          bay,
          model:
            [str(text(inner, 'vendor')), str(text(inner, 'model'))].filter(Boolean).join(' ') ||
            null,
          size: num(text(inner, 'size')),
          temperature: celsius(text(inner, 'temp')),
          ...flags,
          state: diskState(flags),
        };
      })
  );
}

function parseVolumes(xml) {
  return elements(xml, 'vol').map(({ attributes, inner }, index) => {
    const id = attributes.id ?? String(index + 1);
    const flags = {
      mounted: flag(text(inner, 'mounted')),
      encrypted: flag(text(inner, 'encrypted')),
      unlocked: flag(text(inner, 'unlocked')),
    };
    return {
      key: itemKey(id),
      label: str(text(inner, 'label')) ?? str(text(inner, 'name')) ?? `Volume_${id}`,
      size: num(text(inner, 'size')),
      ...flags,
      state: volumeState(flags),
    };
  });
}

function parseAlerts(xml) {
  if (xml === null || xml === undefined) {
    return null;
  }
  // One <alerts> element per alert (wdnas_client); <alert> accepted too.
  return [...elements(xml, 'alerts'), ...elements(xml, 'alert')]
    .filter(({ inner }) => !/<alerts?[\s>]/.test(inner))
    .map(({ inner }) => {
      const code = str(text(inner, 'code'));
      const seq = str(text(inner, 'seq_num'));
      const time = str(text(inner, 'time'));
      return {
        id: [seq, code, time].map((part) => part ?? '').join('|'),
        code,
        level: alertLevel(text(inner, 'level'), code),
        message: str(text(inner, 'msg')) ?? code ?? '',
        description: str(text(inner, 'desc')) ?? '',
      };
    })
    .filter((alert) => alert.id !== '||');
}

/**
 * The snapshot of one read.
 * @param {{ sysinfo: string, device: string|null, firmware: string|null,
 *   resource: string|null, alerts: string|null, errors?: Record<string, string> }} raw
 */
export function parseSnapshot(raw) {
  const total = num(text(raw.sysinfo, 'total_size'));
  const used = num(text(raw.sysinfo, 'total_used_size'));
  const unused = num(text(raw.sysinfo, 'total_unused_size'));
  let usedPercent = null;
  if (total !== null && total > 0) {
    if (used !== null) {
      usedPercent = (used / total) * 100;
    } else if (unused !== null) {
      usedPercent = 100 - (unused / total) * 100;
    }
  }
  usedPercent = clampPercent(usedPercent);

  const cpu = clampPercent(num(text(raw.resource, 'cpu')));
  const memTotal = num(text(raw.resource, 'mem_total'));
  const memFree = num(text(raw.resource, 'mem_free'));
  const memory =
    memTotal !== null && memTotal > 0 && memFree !== null
      ? clampPercent(((memTotal - memFree) / memTotal) * 100)
      : null;

  const disks = parseDisks(raw.sysinfo);
  const temperatures = disks.map((disk) => disk.temperature).filter((value) => value !== null);

  return {
    serial: str(text(raw.device, 'serial_number')),
    name: str(text(raw.device, 'name')),
    description: str(text(raw.device, 'description')),
    firmware: str(text(raw.firmware, 'fw')),
    usedPercent,
    freePercent: usedPercent === null ? null : 100 - usedPercent,
    total,
    cpu,
    memory,
    maxTemperature: temperatures.length ? Math.max(...temperatures) : null,
    disks,
    volumes: parseVolumes(raw.sysinfo),
    alerts: parseAlerts(raw.alerts),
    errors: raw.errors ?? {},
  };
}
