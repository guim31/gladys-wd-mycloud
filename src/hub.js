// -----------------------------------------------------------------------------
// The NAS hub: reads the NAS on a timer of the container (the interval chosen
// in the configuration, one minute at most often), publishes the states of the
// NAS device when they change, fires the scene events (src/alerts.js), and
// serves the views of the widget and of the "Test the connection" action.
// (Adapted from guim31/gladys-ugreen-nas.)
//
// Gladys never polls the device (should_poll: false): the configurable
// interval goes up to 10 minutes, beyond the fixed list of the core
// scheduler, and the scene events must fire whether the NAS was added to
// Gladys or not.
//
// Only what changed is sent (publishChangedStates of the SDK); every value is
// sent again after 6 hours unchanged, before the core marks it outdated.
//
// Logs stay quiet: a normal read writes at the debug level only, and a failure
// that repeats on every read writes one line when it starts and one when it
// ends.
//
// A refused password is never retried on the timer: My Cloud OS may lock the
// account after failed logins. Saving the configuration, "Test the
// connection" or the Refresh button of the widget try again.
// -----------------------------------------------------------------------------

import { createHash } from 'node:crypto';
import { DEVICE_TRANSPORTS, createLogger } from '@gladysassistant/integration-sdk';
import { Watcher } from './alerts.js';
import { hostOf, isComplete } from './config.js';
import { blueprint, buildDevice, deviceIds, deviceStates } from './devices.js';
import { ERROR_KINDS, WdClient } from './wd/client.js';
import { parseSnapshot } from './wd/model.js';
import {
  ALERT_LEVEL_TEXT,
  ActionFailure,
  CONNECTION_TEXT,
  DISK_STATE_TEXT,
  DISK_TEXT,
  ERROR_TEXT,
  REPORT_TEXT,
  VOLUME_STATE_TEXT,
  everyLanguage,
  labelled,
  pick,
} from './texts.js';

const logger = createLogger({ name: 'wd-mycloud-hub' });

export const WIDGET_KEY = 'nas';

// Scene trigger keys (manifest `scene_triggers`): permanent once published.
export const TRIGGERS = Object.freeze({
  DISK: 'disk_problem',
  VOLUME: 'volume_problem',
  ALERT: 'nas_alert',
  UNREACHABLE: 'nas_unreachable',
});

export const HUB_TIMINGS = {
  // A NAS that fails once is read again this soon, to tell a blip from an outage.
  retryMs: 20_000,
  // Failures in a row before the NAS counts as unreachable (scene event).
  downAfterFailures: 2,
  // An unchanged value is sent again after this long.
  heartbeatMs: 6 * 3600_000,
};

// The errors that wait for the user instead of being retried on the timer.
const BLOCKING = new Set([ERROR_KINDS.AUTH]);

// The errors that leave the NAS offline at once (a transient HTTP error does not).
const REFUSING = new Set([ERROR_KINDS.AUTH, ERROR_KINDS.NOT_WD, ERROR_KINDS.HTTPS]);

// The stand-in NAS id built from the address (see nasId).
const HASH_ID = /^h[0-9a-f]{12}$/;

const signature = (config) => JSON.stringify([config.url, config.username, config.password]);

export class NasHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake Gladys)
   * @param {object} options.store persistence (src/store.js)
   * @param {Function} [options.request] HTTP seam (src/wd/http.js)
   * @param {boolean} [options.timers] periodic timers (off in tests)
   * @param {object} [options.timings] HUB_TIMINGS overrides
   * @param {() => number} [options.now]
   */
  constructor({ gladys, store, request, timers = true, timings, now }) {
    this.gladys = gladys;
    this.store = store;
    this.request = request;
    this.timersEnabled = timers;
    this.timings = { ...HUB_TIMINGS, ...timings };
    this.now = now ?? (() => Date.now());
    this.config = null;
    this.signature = null;
    this.client = null;
    this.watcher = new Watcher();
    this.resetRead();
    this.transport = null;
    this.connection = null;
    this.discovered = null;
    this.pollTimer = null;
    this.retryTimer = null;
    this.polling = null;
    this.stopped = false;
    /** The failures already logged, until they end (see failed/recovered). */
    this.failing = new Set();
  }

  resetRead() {
    /** @type {object|null} the last snapshot read (src/wd/model.js) */
    this.snapshot = null;
    /** The NAS feature keys seen since this client started (src/devices.js blueprint). */
    this.keep = new Set();
    this.readAt = 0;
    this.error = null;
    this.failures = 0;
    this.down = false;
  }

  // --- Lifecycle -------------------------------------------------------------

  async start(config) {
    this.watcher = new Watcher(await this.store.load());
    await this.reconfigure(config);
  }

  /** Gladys reconnected (it restarted): send everything again. */
  async resync(config) {
    this.transport = null;
    this.connection = null;
    this.discovered = null;
    await this.reconfigure(config, { force: true });
  }

  async reconfigure(config, { force = false } = {}) {
    const languageChanged = this.config?.language !== config.language;
    this.config = config;
    const wanted = isComplete(config) ? signature(config) : null;
    if (wanted !== this.signature) {
      this.signature = wanted;
      this.client = wanted
        ? new WdClient({
            url: config.url,
            username: config.username,
            password: config.password,
            request: this.request,
            now: this.now,
          })
        : null;
      // Another address may be another NAS: nothing of the old one is kept.
      clearTimeout(this.retryTimer);
      this.resetRead();
      this.transport = null;
    }
    if (languageChanged) {
      this.discovered = null;
    }
    if (this.client) {
      await this.poll({ manual: true });
    }
    await this.afterChanges(true, { publish: true, force });
    this.schedulePoll();
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.pollTimer);
    clearTimeout(this.retryTimer);
    await this.store.flush();
  }

  schedulePoll() {
    clearTimeout(this.pollTimer);
    if (!this.timersEnabled || this.stopped || !this.client) {
      return;
    }
    this.pollTimer = setTimeout(async () => {
      try {
        await this.afterChanges(await this.poll());
        this.recovered('poll');
      } catch (err) {
        this.failed('poll', 'Read cycle failed', err);
      }
      this.schedulePoll();
    }, this.config.pollIntervalMs);
    this.pollTimer.unref?.();
  }

  // --- Names and identities ----------------------------------------------------

  /** The platform id of the NAS: its serial number, else something stable enough. */
  get nasId() {
    const saved = this.watcher.saved.nas;
    // A NAS added to Gladys under the stand-in id (its serial unreadable then)
    // keeps it: switching would orphan the device and its history.
    if (saved && HASH_ID.test(saved) && this.isAdded(saved)) {
      return saved;
    }
    if (this.snapshot?.serial) {
      return this.snapshot.serial;
    }
    if (saved) {
      return saved;
    }
    return this.config?.url
      ? `h${createHash('sha1').update(this.config.url).digest('hex').slice(0, 12)}`
      : null;
  }

  isAdded(nasId) {
    const id = deviceIds(this.gladys, nasId).device;
    return (this.gladys.devices ?? []).some((device) => device.external_id === id);
  }

  /** The NAS name: the one set in My Cloud OS, or its address. */
  get nasName() {
    return this.snapshot?.name ?? (this.config?.url ? hostOf(this.config.url) : 'WD My Cloud');
  }

  nasDeviceId() {
    const nasId = this.nasId;
    return nasId ? deviceIds(this.gladys, nasId).device : null;
  }

  /** The NAS device, when the user added it to Gladys. */
  createdDevice() {
    const id = this.nasDeviceId();
    return id
      ? ((this.gladys.devices ?? []).find((device) => device.external_id === id) ?? null)
      : null;
  }

  // --- Devices -----------------------------------------------------------------

  discoveredDevices() {
    if (!this.snapshot) {
      return [];
    }
    return [
      buildDevice(this.gladys, {
        nasId: this.nasId,
        name: this.nasName,
        model: this.snapshot.description,
        snapshot: this.snapshot,
        language: this.config.language,
        keep: this.keep,
      }),
    ];
  }

  /** Publish the Discovery list when it changed (a disk added, a volume created…). */
  async publishDevices({ force = false } = {}) {
    if (!this.snapshot) {
      return;
    }
    const devices = this.discoveredDevices();
    const key = JSON.stringify(devices);
    if (!force && key === this.discovered) {
      return;
    }
    try {
      await this.gladys.publishDiscoveredDevices(devices);
      this.discovered = key;
      this.recovered('discovery');
    } catch (err) {
      this.failed('discovery', `Discovered devices refused: ${err.message}`);
    }
  }

  /** "Search" in the Discovery tab: read the NAS, publish the list again. */
  async rediscover() {
    await this.poll({ manual: true });
    await this.afterChanges(true, { publish: true });
  }

  /** The user added (or updated) the NAS: its states sent before were dropped by Gladys. */
  async onDeviceCreated(device) {
    if (device?.external_id !== this.nasDeviceId()) {
      return;
    }
    // A device deleted then added again is a new row in Gladys: no badge yet.
    this.transport = null;
    await this.publishStates({ force: true });
    await this.publishTransport();
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
  }

  onDeviceDeleted(device) {
    if (device?.external_id === this.nasDeviceId()) {
      this.transport = null;
      this.gladys.requestWidgetRefresh(WIDGET_KEY);
    }
  }

  // --- Reading the NAS -----------------------------------------------------------

  /**
   * Read the NAS and apply what changed. Concurrent calls share the read. A
   * refused login is only tried again on a manual request.
   * @returns {Promise<boolean>} whether the widget should be refreshed now
   */
  poll({ manual = false } = {}) {
    if (!this.client) {
      return Promise.resolve(false);
    }
    if (!manual && this.error && BLOCKING.has(this.error.kind)) {
      return Promise.resolve(false);
    }
    const client = this.client;
    // Shared by the calls on the same client; a new configuration reads anew.
    if (this.polling?.client !== client) {
      const promise = this.read(client, manual).finally(() => {
        if (this.polling?.promise === promise) {
          this.polling = null;
        }
      });
      this.polling = { client, promise };
    }
    return this.polling.promise;
  }

  async read(client, manual) {
    try {
      const raw = await client.read({ manual });
      return client === this.client ? await this.applySuccess(raw) : false;
    } catch (err) {
      if (!err.kind) {
        throw err;
      }
      return client === this.client ? this.applyFailure(err) : false;
    }
  }

  async applySuccess(raw) {
    const snapshot = parseSnapshot(raw);
    logger.debug(`Read: ${snapshot.volumes.length} volume(s), ${snapshot.disks.length} disk(s)`);
    const widgetChanged = this.error !== null || this.readAt === 0 || this.down;
    if (this.error || this.down) {
      logger.info(`${this.config.url ? hostOf(this.config.url) : 'NAS'} answers again`);
    }
    if (!this.snapshot) {
      const parts = Object.entries(snapshot.errors).map(([part, message]) => `${part}: ${message}`);
      logger.info(
        `Connected to ${snapshot.description ?? 'a My Cloud'} (firmware ${snapshot.firmware ?? '?'}), ` +
          `${snapshot.volumes.length} volume(s), ${snapshot.disks.length} disk(s)` +
          (parts.length ? `; not readable: ${parts.join(', ')}` : ''),
      );
    }
    this.snapshot = snapshot;
    for (const feature of blueprint(snapshot, this.config.language, this.keep)) {
      this.keep.add(feature.key);
    }
    this.error = null;
    this.failures = 0;
    this.down = false;
    this.readAt = this.now();
    clearTimeout(this.retryTimer);

    this.watcher.bind(this.nasId);
    this.watcher.markReachable();
    let changed = widgetChanged;
    const language = this.config.language;
    const nasName = this.nasName;
    for (const disk of this.watcher.disks(snapshot.disks)) {
      changed = true;
      logger.warn(`${nasName} disk ${disk.bay}: ${disk.state}`);
      await this.fireEvent(TRIGGERS.DISK, {
        nas_name: nasName,
        bay: disk.bay,
        disk_name: `${pick(DISK_TEXT, language)} ${disk.bay}`,
        model: disk.model ?? '',
        state: pick(DISK_STATE_TEXT[disk.state], language),
        temperature: disk.temperature ?? 0,
      });
    }
    for (const volume of this.watcher.volumes(snapshot.volumes)) {
      changed = true;
      logger.warn(`${nasName} ${volume.label}: ${volume.state}`);
      await this.fireEvent(TRIGGERS.VOLUME, {
        nas_name: nasName,
        volume_name: volume.label,
        state: pick(VOLUME_STATE_TEXT[volume.state], language),
      });
    }
    for (const alert of this.watcher.alerts(snapshot.alerts)) {
      logger.debug(`${nasName} alert ${alert.code ?? ''} (${alert.level}): ${alert.message}`);
      await this.fireEvent(TRIGGERS.ALERT, {
        level: alert.level,
        nas_name: nasName,
        level_name: pick(ALERT_LEVEL_TEXT[alert.level], language),
        message: alert.message.slice(0, 255),
        description: alert.description.slice(0, 500),
        code: alert.code ?? '',
      });
    }
    this.store.save(this.watcher.saved);
    await this.publishStates();
    return changed;
  }

  async applyFailure(err) {
    const wasError = this.error?.kind;
    this.error = { kind: err.kind, message: err.message };
    this.readAt = this.now();
    if (wasError !== err.kind) {
      logger.warn(`NAS: ${err.message}`);
    }
    // Only silence counts as unreachable: a refused password or a busy
    // session is reported by the connection status.
    if (err.kind !== ERROR_KINDS.UNREACHABLE) {
      this.failures = 0;
      if (REFUSING.has(err.kind)) {
        await this.publishStates(); // online 0, sent once (only changes go out)
      }
      return wasError !== err.kind;
    }
    this.failures += 1;
    if (this.failures === 1) {
      this.scheduleRetry();
    }
    if (!this.down && this.failures >= this.timings.downAfterFailures) {
      this.down = true;
      if (this.watcher.markUnreachable()) {
        this.store.save(this.watcher.saved);
        await this.fireEvent(TRIGGERS.UNREACHABLE, {
          nas_name: this.nasName,
          error: pick(ERROR_TEXT[err.kind], this.config.language),
        });
      }
      await this.publishStates();
      return true;
    }
    return wasError !== err.kind;
  }

  scheduleRetry() {
    clearTimeout(this.retryTimer);
    if (!this.timersEnabled || this.stopped) {
      return;
    }
    this.retryTimer = setTimeout(() => {
      this.poll()
        .then((changed) => this.afterChanges(changed))
        .then(() => this.recovered('poll'))
        .catch((err) => this.failed('poll', 'Read cycle failed', err));
    }, this.timings.retryMs);
    this.retryTimer.unref?.();
  }

  async fireEvent(key, data) {
    try {
      await this.gladys.publishSceneEvent(key, data);
      this.recovered('scene event');
    } catch (err) {
      this.failed('scene event', `Scene event ${key} refused: ${err.message}`);
    }
  }

  /**
   * A failure that may repeat on every read: logged when it starts, then at
   * the debug level only, until recovered() logs its end.
   */
  failed(key, message, err) {
    // An exception (err given) is a bug: error, with its stack.
    const first = err ? logger.error : logger.warn;
    const log = this.failing.has(key) ? logger.debug : first;
    this.failing.add(key);
    log(...(err ? [message, err] : [message]));
  }

  recovered(key) {
    if (this.failing.delete(key)) {
      logger.info(`${key}: back to normal`);
    }
  }

  // --- Publishing to Gladys ----------------------------------------------------------

  /**
   * The states of the NAS device, when the user added it.
   * @param {object} [options]
   * @param {boolean} [options.force] send even unchanged values (a device just added)
   */
  async publishStates({ force = false } = {}) {
    const device = this.createdDevice();
    if (!device) {
      return;
    }
    // Offline: the NAS is silent for good, or refuses us (not a busy session).
    const offline =
      this.error !== null &&
      (REFUSING.has(this.error.kind) || (this.error.kind === ERROR_KINDS.UNREACHABLE && this.down));
    const context = { online: !offline, language: this.config.language };
    let states;
    if (this.snapshot && (this.error === null || force)) {
      // A device just added gets the last values read, even during an error.
      states = deviceStates(this.gladys, {
        nasId: this.nasId,
        snapshot: this.snapshot,
        context,
        keep: this.keep,
      });
    } else if (offline) {
      // Nothing (new) read: only say the NAS is offline.
      states = deviceStates(this.gladys, { nasId: this.nasId, snapshot: null, context });
    } else {
      return;
    }
    try {
      if (force) {
        // Sent again even unchanged, and remembered for the next comparisons.
        this.gladys.forgetPublishedStates(device.external_id);
      }
      await this.gladys.publishChangedStates(states, { heartbeat: this.timings.heartbeatMs });
      this.recovered('states');
    } catch (err) {
      this.failed('states', `States refused: ${err.message}`);
    }
  }

  async afterChanges(widgetChanged, { publish = false, force = false } = {}) {
    await this.publishDevices({ force: publish });
    if (force) {
      await this.publishStates({ force: true });
    }
    await this.publishTransport();
    await this.publishConnectionStatus();
    if (widgetChanged) {
      this.gladys.requestWidgetRefresh(WIDGET_KEY);
    }
  }

  /** The badge of the added NAS: "local", or "unreachable". */
  async publishTransport() {
    const device = this.createdDevice();
    if (this.readAt === 0 || !device) {
      return;
    }
    const transport =
      this.error === null || this.error.kind === ERROR_KINDS.BUSY
        ? DEVICE_TRANSPORTS.LOCAL
        : DEVICE_TRANSPORTS.UNREACHABLE;
    if (this.transport === transport) {
      return;
    }
    try {
      await this.gladys.publishTransports([{ external_id: device.external_id, transport }]);
      this.transport = transport;
      this.recovered('transports');
    } catch (err) {
      this.failed('transports', `Transports refused: ${err.message}`);
    }
  }

  /** The text of the current error, in every language. */
  errorMessage() {
    return everyLanguage((language) =>
      labelled(this.nasName, pick(ERROR_TEXT[this.error.kind], language), language).slice(0, 200),
    );
  }

  /** The status under the integration name. */
  connectionStatus() {
    if (!this.config || !this.client) {
      return {
        connected: false,
        message: this.config?.addressInvalid
          ? CONNECTION_TEXT.invalidAddress
          : CONNECTION_TEXT.notConfigured,
      };
    }
    if (!this.error) {
      return { connected: this.snapshot !== null };
    }
    return { connected: false, message: this.errorMessage() };
  }

  async publishConnectionStatus() {
    const status = this.connectionStatus();
    const key = JSON.stringify(status);
    if (key === this.connection) {
      return;
    }
    try {
      await this.gladys.setConnectionStatus(status.connected, status.message);
      this.connection = key;
      this.recovered('connection status');
    } catch (err) {
      this.failed('connection status', `Connection status refused: ${err.message}`);
    }
  }

  // --- Views (widget, test action) --------------------------------------------------

  /** What the widget shows of the NAS. */
  view() {
    return {
      configured: Boolean(this.client),
      name: this.createdDevice()?.name ?? this.nasName,
      online: this.error === null && this.snapshot !== null,
      error: this.error,
      snapshot: this.snapshot,
    };
  }

  /**
   * "Test the connection": read the NAS now. Resolves the report (green in
   * Gladys), throws an ActionFailure (red) when the NAS cannot be read.
   */
  async testConnection() {
    if (!this.client) {
      throw new ActionFailure(this.connectionStatus().message);
    }
    await this.afterChanges(await this.poll({ manual: true }), { publish: true });
    if (this.error || !this.snapshot) {
      throw new ActionFailure(this.error ? this.errorMessage() : CONNECTION_TEXT.notConfigured);
    }
    const { snapshot } = this;
    return everyLanguage((language) => {
      const text = REPORT_TEXT[language];
      const parts = [
        text.ok,
        [snapshot.description, snapshot.firmware ? text.firmware(snapshot.firmware) : null]
          .filter(Boolean)
          .join(', '),
        text.volumes(snapshot.volumes.length),
        text.disks(snapshot.disks.length),
      ];
      return labelled(this.nasName, parts.filter(Boolean).join(', '), language).slice(0, 200);
    });
  }
}
