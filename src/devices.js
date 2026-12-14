// -----------------------------------------------------------------------------
// The Gladys device of a My Cloud NAS, proposed in the Discovery tab: one
// device, the NAS, the user adds it (nothing is created on their behalf):
//
//   - online, space used and free, CPU and memory load, firmware version;
//   - per volume: state (mounted, locked, not mounted) and alert;
//   - per disk bay: temperature, state (healthy, asleep, too hot, not
//     detected, unhealthy, failed) and alert.
//
// Identity: the serial number of the NAS; the feature keys carry the bay
// number of a disk (a replaced disk keeps its features and history) and the
// id of a volume. Never a label: the user renames volumes.
//
// Category/type couples come from the core table (see
// test/gladys-rules.test.js). The core has no generic "percent" category:
// usage percentages are `level-sensor/liquid-level-percent` (a fill level,
// the couple guim31/gladys-ugreen-nas, Glances and Brother already use),
// which also gives the gauge a 0-100 range. The states are `text/text` words
// in the configured language, next to an `input/binary` alert (1 = needs
// attention) that scenes and history can use.
//
// Published with should_poll: false: the integration reads the NAS on its own
// timer (src/hub.js), at the interval chosen in the configuration.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as CATEGORY,
  DEVICE_FEATURE_TYPES as TYPE,
  DEVICE_FEATURE_UNITS as UNIT,
} from '@gladysassistant/integration-sdk';
import { DISK_STATES, VOLUME_STATES } from './wd/model.js';
import { DISK_STATE_TEXT, VOLUME_STATE_TEXT, pick } from './texts.js';

export const DEVICE_TYPE = 'nas';

// Feature keys (`<item>_<suffix>` for a disk or a volume): permanent once published.
export const FEATURE_KEYS = Object.freeze({
  ONLINE: 'online',
  USED: 'used_percent',
  FREE: 'free_percent',
  CPU: 'cpu',
  MEMORY: 'memory',
  FIRMWARE: 'firmware',
  STATE: 'state',
  ALERT: 'alert',
  TEMPERATURE: 'temperature',
});

const K = FEATURE_KEYS;

// Feature names, in the language chosen in the configuration (Gladys does not
// tell a device integration the user's language). Frozen at creation in Gladys.
export const NAMES = {
  en: {
    [K.ONLINE]: 'Online',
    [K.USED]: 'Space used',
    [K.FREE]: 'Free space',
    [K.CPU]: 'CPU',
    [K.MEMORY]: 'Memory',
    [K.FIRMWARE]: 'Firmware',
    disk: (bay, suffix) =>
      `Disk ${bay} ${{ state: 'state', alert: 'alert', temperature: 'temperature' }[suffix]}`,
    volume: (label, suffix) => `${label} ${{ state: 'state', alert: 'alert' }[suffix]}`,
  },
  fr: {
    [K.ONLINE]: 'En ligne',
    [K.USED]: 'Espace utilisé',
    [K.FREE]: 'Espace libre',
    [K.CPU]: 'Processeur',
    [K.MEMORY]: 'Mémoire',
    [K.FIRMWARE]: 'Micrologiciel',
    disk: (bay, suffix) =>
      `${{ state: 'État', alert: 'Alerte', temperature: 'Température' }[suffix]} disque ${bay}`,
    volume: (label, suffix) => `${{ state: 'État', alert: 'Alerte' }[suffix]} ${label}`,
  },
  de: {
    [K.ONLINE]: 'Online',
    [K.USED]: 'Belegter Speicher',
    [K.FREE]: 'Freier Speicher',
    [K.CPU]: 'Prozessor',
    [K.MEMORY]: 'Arbeitsspeicher',
    [K.FIRMWARE]: 'Firmware',
    disk: (bay, suffix) =>
      `Festplatte ${bay} ${{ state: 'Zustand', alert: 'Warnung', temperature: 'Temperatur' }[suffix]}`,
    volume: (label, suffix) => `${label} ${{ state: 'Zustand', alert: 'Warnung' }[suffix]}`,
  },
  es: {
    [K.ONLINE]: 'En línea',
    [K.USED]: 'Espacio usado',
    [K.FREE]: 'Espacio libre',
    [K.CPU]: 'Procesador',
    [K.MEMORY]: 'Memoria',
    [K.FIRMWARE]: 'Firmware',
    disk: (bay, suffix) =>
      `${{ state: 'Estado', alert: 'Alerta', temperature: 'Temperatura' }[suffix]} disco ${bay}`,
    volume: (label, suffix) => `${{ state: 'Estado', alert: 'Alerta' }[suffix]} ${label}`,
  },
};

// Display bounds (the core never applies them on write). Fixed: a bound that
// moves changes the device structure.
export const TEMPERATURE_BOUNDS = [-20, 100];

const round = (value, digits) => {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return null;
  }
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

const percent = {
  definition: {
    category: CATEGORY.LEVEL_SENSOR,
    type: TYPE.LEVEL_SENSOR.LIQUID_LEVEL_PERCENT,
    unit: UNIT.PERCENT,
    min: 0,
    max: 100,
  },
  digits: 1,
};
const binary = {
  definition: { category: CATEGORY.INPUT, type: TYPE.SENSOR.BINARY, min: 0, max: 1 },
  digits: 0,
};
const temperature = {
  definition: {
    category: CATEGORY.DEVICE_TEMPERATURE_SENSOR,
    type: TYPE.SENSOR.DECIMAL,
    unit: UNIT.CELSIUS,
    min: TEMPERATURE_BOUNDS[0],
    max: TEMPERATURE_BOUNDS[1],
  },
  digits: 0,
};
// A text state: min/max are NOT NULL in the core, even for a text.
const text = {
  definition: { category: CATEGORY.TEXT, type: TYPE.TEXT.TEXT, min: 0, max: 0 },
  text: true,
};

const short = (label, max) => (label.length > max ? `${label.slice(0, max - 1)}…` : label);

/**
 * The features of the NAS for a snapshot: shape, name and value of each.
 * @param {object} snapshot src/wd/model.js parseSnapshot
 * @param {string} language feature names language
 * @param {Set<string>} [keep] NAS feature keys seen before: kept when a read
 *   misses them, so that a failed optional command does not change the device
 */
export function blueprint(snapshot, language, keep = new Set()) {
  const has = (key, value) => value !== null || keep.has(key);
  const names = NAMES[language] ?? NAMES.en;
  const features = [
    { key: K.ONLINE, name: names[K.ONLINE], ...binary, value: (s, ctx) => (ctx.online ? 1 : 0) },
  ];
  if (has(K.USED, snapshot.usedPercent)) {
    features.push(
      { key: K.USED, name: names[K.USED], ...percent, value: (s) => s.usedPercent },
      { key: K.FREE, name: names[K.FREE], ...percent, value: (s) => s.freePercent },
    );
  }
  if (has(K.CPU, snapshot.cpu)) {
    features.push({ key: K.CPU, name: names[K.CPU], ...percent, value: (s) => s.cpu });
  }
  if (has(K.MEMORY, snapshot.memory)) {
    features.push({ key: K.MEMORY, name: names[K.MEMORY], ...percent, value: (s) => s.memory });
  }
  if (has(K.FIRMWARE, snapshot.firmware)) {
    features.push({ key: K.FIRMWARE, name: names[K.FIRMWARE], ...text, value: (s) => s.firmware });
  }
  for (const volume of snapshot.volumes) {
    const find = (s) => s.volumes.find((v) => v.key === volume.key);
    const label = short(volume.label, 24);
    features.push(
      {
        key: `volume${volume.key}_${K.STATE}`,
        name: names.volume(label, K.STATE),
        ...text,
        value: (s, ctx) => {
          const v = find(s);
          return v ? pick(VOLUME_STATE_TEXT[v.state], ctx.language) : null;
        },
      },
      {
        key: `volume${volume.key}_${K.ALERT}`,
        name: names.volume(label, K.ALERT),
        ...binary,
        value: (s) => {
          const v = find(s);
          return v ? (VOLUME_STATES[v.state].alert ? 1 : 0) : null;
        },
      },
    );
  }
  for (const disk of snapshot.disks) {
    const find = (s) => s.disks.find((d) => d.key === disk.key);
    const bay = short(disk.bay, 8);
    features.push(
      {
        key: `disk${disk.key}_${K.TEMPERATURE}`,
        name: names.disk(bay, K.TEMPERATURE),
        ...temperature,
        // Not sent while the disk sleeps: the last value stays.
        value: (s) => find(s)?.temperature ?? null,
      },
      {
        key: `disk${disk.key}_${K.STATE}`,
        name: names.disk(bay, K.STATE),
        ...text,
        value: (s, ctx) => {
          const d = find(s);
          return d ? pick(DISK_STATE_TEXT[d.state], ctx.language) : null;
        },
      },
      {
        key: `disk${disk.key}_${K.ALERT}`,
        name: names.disk(bay, K.ALERT),
        ...binary,
        value: (s) => {
          const d = find(s);
          return d ? (DISK_STATES[d.state].alert ? 1 : 0) : null;
        },
      },
    );
  }
  return features;
}

/** External ids of the NAS device. */
export const deviceIds = (gladys, nasId) => gladys.externalIds(DEVICE_TYPE, nasId);

/**
 * The discovery payload of the NAS.
 * @param {object} gladys SDK client
 * @param {object} options
 * @param {string} options.nasId platform id of the NAS
 * @param {string} options.name device name
 * @param {string} [options.model]
 * @param {object} options.snapshot src/wd/model.js parseSnapshot
 * @param {string} [options.language] feature names language
 * @param {Set<string>} [options.keep] see blueprint
 */
export function buildDevice(gladys, { nasId, name, model, snapshot, language = 'en', keep }) {
  const ids = deviceIds(gladys, nasId);
  return {
    name: name.slice(0, 255),
    external_id: ids.device,
    model: (model ?? 'WD My Cloud').slice(0, 255),
    should_poll: false,
    features: blueprint(snapshot, language, keep).map((feature) => ({
      name: feature.name.slice(0, 255),
      external_id: ids.feature(feature.key),
      ...feature.definition,
      read_only: true,
      has_feedback: false,
      keep_history: !feature.text,
    })),
  };
}

/**
 * The states of the NAS, in the `publishStates` format; the features without
 * a value are left out. Without a snapshot, only `online`.
 * @param {object} gladys SDK client
 * @param {{ nasId: string, snapshot: object|null, context: { online: boolean, language: string } }} options
 */
export function deviceStates(gladys, { nasId, snapshot, context, keep }) {
  const ids = deviceIds(gladys, nasId);
  if (!snapshot) {
    return [{ device_feature_external_id: ids.feature(K.ONLINE), state: context.online ? 1 : 0 }];
  }
  const states = [];
  for (const feature of blueprint(snapshot, context.language, keep)) {
    const raw = feature.value(snapshot, context);
    const id = ids.feature(feature.key);
    if (feature.text) {
      // An empty text is ignored by the core: nothing to publish.
      if (typeof raw === 'string' && raw.trim()) {
        states.push({ device_feature_external_id: id, text: raw.slice(0, 255) });
      }
      continue;
    }
    const value = round(raw, feature.digits);
    if (value !== null) {
      states.push({ device_feature_external_id: id, state: value });
    }
  }
  return states;
}
