// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): `nas`.
//
// The use case: a glance at the wall tablet tells whether the NAS is fine and
// how full it is. A gauge of the space used, two of the CPU and memory load,
// the hottest disk as a tile, then the rows: the disks and volumes that need
// attention first, then every disk with its temperature and every volume. A
// NAS that does not answer says so in words.
//
// One NAS per installation, so the only setting hides the optional blocks.
// The figures are sent as values, not bound to device features: the widget
// works before the NAS is added to Gladys.
//
// Budget (8 components, 2 texts): a heading, three gauges, a tile, one status
// list of eight rows at most and a Refresh button; a heading, one text and the
// button when the NAS does not answer.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { WIDGET_KEY } from './hub.js';
import { DISK_STATES, VOLUME_STATES } from './wd/model.js';
import {
  ActionFailure,
  CONNECTION_TEXT,
  DISK_STATE_TEXT,
  DISK_TEXT,
  ERROR_TEXT,
  VOLUME_STATE_TEXT,
  labelled,
  pick,
} from './texts.js';

// Action key of the button and options of the `hide` setting: permanent once published.
export const ACTIONS = Object.freeze({ REFRESH: 'refresh' });
export const HIDEABLE = Object.freeze(['cpu', 'memory', 'temperature', 'list', 'refresh']);

export const MAX_ROWS = 8;

export const TEXT = {
  waiting: {
    en: 'Waiting for the first answer of the NAS…',
    fr: 'En attente de la première réponse du NAS…',
    de: 'Warte auf die erste Antwort des NAS …',
    es: 'Esperando la primera respuesta del NAS…',
  },
  used: { en: 'Space used', fr: 'Espace utilisé', de: 'Belegt', es: 'Espacio usado' },
  cpu: { en: 'CPU', fr: 'Processeur', de: 'Prozessor', es: 'Procesador' },
  memory: { en: 'Memory', fr: 'Mémoire', de: 'Speicher', es: 'Memoria' },
  hottest: {
    en: 'Hottest disk',
    fr: 'Disque le + chaud',
    de: 'Heißeste Platte',
    es: 'Disco más caliente',
  },
  firmware: { en: 'Firmware', fr: 'Micrologiciel', de: 'Firmware', es: 'Firmware' },
  more: { en: 'Others', fr: 'Autres', de: 'Weitere', es: 'Otros' },
  refresh: { en: 'Refresh', fr: 'Actualiser', de: 'Aktualisieren', es: 'Actualizar' },
  refreshed: {
    en: 'NAS read again.',
    fr: 'NAS relu.',
    de: 'NAS neu gelesen.',
    es: 'NAS leído de nuevo.',
  },
};

const t = (text, language) => pick(text, language);
const fit = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** Danger from 90, warning from 80: what a monitoring tool shows in red and orange. */
const usageColor = (value) =>
  value >= 90 ? WIDGET_COLORS.DANGER : value >= 80 ? WIDGET_COLORS.WARNING : WIDGET_COLORS.SUCCESS;
// WD Red drives are rated up to 65 °C; above 50 °C a disk runs hot.
const temperatureColor = (celsius) =>
  celsius >= 60
    ? WIDGET_COLORS.DANGER
    : celsius >= 50
      ? WIDGET_COLORS.WARNING
      : WIDGET_COLORS.NEUTRAL;
const stateColor = (severity) => (severity >= 2 ? WIDGET_COLORS.DANGER : WIDGET_COLORS.WARNING);

/** The `hide` setting: a list of HIDEABLE options (an array, or a comma list). */
export function hiddenBlocks(settings) {
  const raw = settings?.hide;
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
  return new Set(list.map((item) => String(item).trim()).filter((item) => HIDEABLE.includes(item)));
}

function message(text, language, ttl = 300) {
  return {
    ttl_seconds: ttl,
    components: [{ type: 'text', variant: 'body', text: t(text, language) }],
  };
}

const refreshButton = (language) => ({
  type: 'button',
  label: t(TEXT.refresh, language),
  icon: 'refresh-cw',
  style: 'secondary',
  action: { key: ACTIONS.REFRESH },
});

const gauge = (label, value, language) => ({
  type: 'gauge',
  value: Math.round(value),
  min: 0,
  max: 100,
  unit: '%',
  label: t(label, language),
  color: usageColor(value),
});

/** The rows of the status list, the problems first. */
export function rows(snapshot, language) {
  const alerts = [];
  const others = [];
  for (const disk of snapshot.disks) {
    const state = DISK_STATES[disk.state];
    const label = fit(`${t(DISK_TEXT, language)} ${disk.bay}`, 40);
    if (state.alert) {
      alerts.push({
        label,
        value: t(DISK_STATE_TEXT[disk.state], language),
        icon: 'alert-octagon',
        color: stateColor(state.severity),
      });
      continue;
    }
    others.push({
      label,
      value:
        disk.temperature === null
          ? t(DISK_STATE_TEXT[disk.state], language)
          : `${Math.round(disk.temperature)} °C`,
      icon: 'hard-drive',
      color: disk.temperature === null ? WIDGET_COLORS.NEUTRAL : temperatureColor(disk.temperature),
    });
  }
  for (const volume of snapshot.volumes) {
    const state = VOLUME_STATES[volume.state];
    (state.alert ? alerts : others).push({
      label: fit(volume.label, 40),
      value: t(VOLUME_STATE_TEXT[volume.state], language),
      icon: state.alert ? 'alert-triangle' : 'database',
      color: state.alert ? stateColor(state.severity) : WIDGET_COLORS.SUCCESS,
    });
  }
  if (snapshot.firmware) {
    others.push({
      label: t(TEXT.firmware, language),
      value: fit(snapshot.firmware, 40),
      icon: 'info',
      color: WIDGET_COLORS.NEUTRAL,
    });
  }
  const all = [...alerts, ...others];
  if (all.length <= MAX_ROWS) {
    return all;
  }
  const shown = all.slice(0, MAX_ROWS - 1);
  shown.push({
    label: t(TEXT.more, language),
    value: `+${all.length - shown.length}`,
    icon: 'more-horizontal',
    color: WIDGET_COLORS.NEUTRAL,
  });
  return shown;
}

/** The gauges, the tile and the rows of a NAS that answers. */
function nasComponents(snapshot, language, hidden) {
  const components = [];
  if (snapshot.usedPercent !== null) {
    components.push(gauge(TEXT.used, snapshot.usedPercent, language));
  }
  if (snapshot.cpu !== null && !hidden.has('cpu')) {
    components.push(gauge(TEXT.cpu, snapshot.cpu, language));
  }
  if (snapshot.memory !== null && !hidden.has('memory')) {
    components.push(gauge(TEXT.memory, snapshot.memory, language));
  }
  if (snapshot.maxTemperature !== null && !hidden.has('temperature')) {
    components.push({
      type: 'value',
      value: Math.round(snapshot.maxTemperature),
      unit: '°C',
      label: t(TEXT.hottest, language),
      icon: 'thermometer',
      color: temperatureColor(snapshot.maxTemperature),
    });
  }
  const items = hidden.has('list') ? [] : rows(snapshot, language);
  if (items.length > 0) {
    components.push({ type: 'status', items });
  }
  return components;
}

async function get(hub, { language = 'en', settings = {} } = {}) {
  const view = hub.view();
  const hidden = hiddenBlocks(settings);
  const button = hidden.has('refresh') ? [] : [refreshButton(language)];
  if (!view.configured) {
    return message(
      hub.config?.addressInvalid ? CONNECTION_TEXT.invalidAddress : CONNECTION_TEXT.notConfigured,
      language,
    );
  }
  if (!view.online) {
    if (!view.error) {
      return message(TEXT.waiting, language, 30);
    }
    return {
      ttl_seconds: 30,
      components: [
        { type: 'text', variant: 'heading', text: fit(view.name, 40) },
        {
          type: 'text',
          variant: 'body',
          text: labelled(view.name, t(ERROR_TEXT[view.error.kind], language), language),
        },
        ...button,
      ],
    };
  }
  return {
    ttl_seconds: 60,
    components: [
      { type: 'text', variant: 'heading', text: fit(view.name, 40) },
      ...nasComponents(view.snapshot, language, hidden),
      ...button,
    ],
  };
}

async function action(hub, { actionKey }) {
  if (actionKey !== ACTIONS.REFRESH) {
    throw new Error(`Unknown action ${actionKey}`);
  }
  if (!hub.client) {
    throw new ActionFailure(
      hub.config?.addressInvalid ? CONNECTION_TEXT.invalidAddress : CONNECTION_TEXT.notConfigured,
    );
  }
  // A manual request: also tries again a password refused before.
  await hub.afterChanges(await hub.poll({ manual: true }));
  if (hub.error) {
    throw new ActionFailure(hub.errorMessage());
  }
  return TEXT.refreshed;
}

export const WIDGETS = {
  [WIDGET_KEY]: { get, action },
};
