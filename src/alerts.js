// -----------------------------------------------------------------------------
// What the scene triggers compare with, read after read: the state of every
// disk and volume, the alerts of the NAS already seen, and whether the NAS was
// announced unreachable. Pure bookkeeping, no I/O: the hub (src/hub.js) feeds
// it every read and fires the events it returns. The tables live in /data
// (src/store.js) so a restart neither repeats an announcement nor misses one.
// (Adapted from guim31/gladys-ugreen-nas.)
//
//   - a disk or a volume is announced when its state needs attention and is
//     worse than the one recorded: healthy -> too hot fires, too hot ->
//     failed fires again, failed -> too hot does not. Back to healthy re-arms;
//   - an alert of the NAS is announced once, the first read it shows up;
//   - the NAS is announced unreachable once, until it answers again.
//
// The first read records the states and the alerts already there without any
// event: nothing has changed, and no scene could exist yet. The tables are
// those of one NAS: another serial number starts them afresh.
// -----------------------------------------------------------------------------

import { DISK_STATES, VOLUME_STATES } from './wd/model.js';

// The alert ids remembered: more than the NAS keeps in its list.
export const MAX_SEEN_ALERTS = 200;

const object = (value) =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : {};

export class Watcher {
  constructor(saved = {}) {
    const tables = object(saved);
    this.saved = {
      nas: typeof tables.nas === 'string' ? tables.nas : null,
      disks: object(tables.disks),
      volumes: object(tables.volumes),
      alerts: Array.isArray(tables.alerts)
        ? tables.alerts.filter((id) => typeof id === 'string')
        : null,
      unreachable: tables.unreachable === true,
    };
  }

  /** Bind the tables to a NAS; returns whether they were reset. */
  bind(nasId) {
    if (this.saved.nas === nasId) {
      return false;
    }
    const first = this.saved.nas === null;
    this.saved = {
      nas: nasId,
      disks: {},
      volumes: {},
      alerts: null,
      unreachable: first && this.saved.unreachable,
    };
    return true;
  }

  static transitions(table, items, states) {
    const events = [];
    for (const item of items) {
      const previous = table[item.key];
      table[item.key] = item.state;
      if (previous === undefined || !states[previous] || !states[item.state]) {
        continue;
      }
      const now = states[item.state];
      if (now.alert && now.severity > states[previous].severity) {
        events.push(item);
      }
    }
    return events;
  }

  /** @returns {Array<object>} the disks whose state just got worse */
  disks(disks) {
    return Watcher.transitions(this.saved.disks, disks ?? [], DISK_STATES);
  }

  /** @returns {Array<object>} the volumes whose state just got worse */
  volumes(volumes) {
    return Watcher.transitions(this.saved.volumes, volumes ?? [], VOLUME_STATES);
  }

  /**
   * @param {Array<object>|null} alerts the alert list of the NAS (null: not readable)
   * @returns {Array<object>} the alerts never seen before
   */
  alerts(alerts) {
    if (!alerts) {
      return [];
    }
    const first = this.saved.alerts === null;
    const seen = new Set(this.saved.alerts ?? []);
    const fresh = alerts.filter((alert) => !seen.has(alert.id));
    // Every id seen, newest last, the oldest forgotten first.
    const kept = [...(this.saved.alerts ?? []), ...fresh.map((alert) => alert.id)];
    this.saved.alerts = [...new Set(kept)].slice(-MAX_SEEN_ALERTS);
    return first ? [] : fresh;
  }

  /** The NAS stopped answering; returns whether it is news. */
  markUnreachable() {
    if (this.saved.unreachable) {
      return false;
    }
    this.saved.unreachable = true;
    return true;
  }

  /** The NAS answers; returns whether it was announced unreachable. */
  markReachable() {
    const was = this.saved.unreachable;
    this.saved.unreachable = false;
    return was;
  }
}
