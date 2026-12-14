// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
//
// One NAS per installation: the address of its web interface (plain HTTP on
// port 80 by default, HTTPS when typed), its admin account, the refresh
// interval and the language of the texts sent to Gladys.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Refresh intervals offered in the configuration, in seconds: one minute at
// most often, the cadence asked for a NAS.
export const POLL_INTERVALS = ['60', '120', '300', '600'];

export const DEFAULT_CONFIG = {
  address: '',
  username: 'admin',
  password: '',
  poll_interval: '120',
  language: 'fr',
};

/**
 * Parse the address typed by the user into a base URL: a bare host or IP
 * (`192.0.2.50`, `wdmycloud`), `host:port`, or a URL copied from the browser
 * (`https://192.0.2.50/#/dashboard`). HTTP by default. The path is dropped:
 * the web interface always lives at the root.
 * @param {unknown} raw
 * @returns {string|null} `http(s)://host[:port]`, null when unusable
 */
export function parseAddress(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const text = raw.trim();
  if (!text) {
    return null;
  }
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text);
  let url;
  try {
    url = new URL(hasScheme ? text : `http://${text}`);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) {
    return null;
  }
  // Credentials in the address would end up in the logs and the messages.
  if (url.username || url.password) {
    return null;
  }
  return url.origin;
}

/** Host part shown to the user (no scheme, no default port). */
export const hostOf = (url) => url.replace(/^https?:\/\//, '');

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 * @returns {{ url: string|null, addressInvalid: boolean, username: string, password: string,
 *   pollIntervalMs: number, language: string }}
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const text = (key) => (typeof source[key] === 'string' ? source[key].trim() : '');
  const pick = (key, list) => {
    const value = source[key] === undefined || source[key] === null ? '' : String(source[key]);
    return list.includes(value) ? value : DEFAULT_CONFIG[key];
  };
  const typed = text('address');
  const url = parseAddress(typed);
  return {
    url,
    addressInvalid: Boolean(typed) && url === null,
    username: text('username') || DEFAULT_CONFIG.username,
    // A pasted password often carries a trailing new line; spaces are kept.
    password:
      typeof source.password === 'string' ? source.password.replace(/^[\r\n]+|[\r\n]+$/g, '') : '',
    pollIntervalMs: Number(pick('poll_interval', POLL_INTERVALS)) * 1000,
    language: LANGUAGES.includes(source.language) ? source.language : DEFAULT_CONFIG.language,
  };
}

/** Whether the configuration has everything needed to log in. */
export const isComplete = (config) => Boolean(config.url && config.username && config.password);
