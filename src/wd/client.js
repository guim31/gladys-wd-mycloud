// -----------------------------------------------------------------------------
// My Cloud OS client: the undocumented endpoints the web interface of a WD
// My Cloud NAS uses, on its own address (no cloud, mycloud.com is never
// contacted). As documented and used by J-shw/wdnas_client (MIT), the library
// behind the Home Assistant integration J-shw/ha-mycloud:
//
//   login (OS 5)   POST /nas/v1/auth, JSON { username, password: base64 }
//                  -> PHPSESSID cookie;
//   login (OS 3)   POST /cgi-bin/login_mgr.cgi, form cmd=wd_login, username,
//                  pwd (base64) -> PHPSESSID and WD-CSRF-TOKEN cookies, the
//                  token sent back as the X-CSRF-Token header. Tried only when
//                  the OS 5 path answers 404;
//   storage        GET  /xml/sysinfo.xml: disks, volumes, total/used sizes;
//   identity       POST /cgi-bin/system_mgr.cgi cmd=cgi_get_device_info;
//   firmware       POST /cgi-bin/system_mgr.cgi cmd=get_firm_v_xml;
//   load           POST /cgi-bin/status_mgr.cgi cmd=resource: CPU, memory;
//   alerts         POST /cgi-bin/system_mgr.cgi cmd=cgi_get_alert.
//
// Read only: nothing else is ever sent. The session cookie is kept between
// reads, not one login per read: the admin account of My Cloud OS holds one
// web session at a time, and every login ends the previous one. When the
// session is refused (the web interface took it over), the client logs in
// again once; when the session is lost again less than SESSION_PAUSE_MS after
// a login, it pauses the automatic logins for that long, so the user can work
// in the web interface. A request of the user (test, refresh) never waits.
//
// The password and the cookies are never logged, never put in an error message.
// -----------------------------------------------------------------------------

import { httpRequest } from './http.js';
import { isXml } from './xml.js';

export const ERROR_KINDS = Object.freeze({
  UNREACHABLE: 'unreachable', // no answer: off, wrong address, firewall
  AUTH: 'auth', // user name or password refused
  NOT_WD: 'not_wd', // something answers, not My Cloud OS
  HTTPS: 'https', // the NAS redirects to HTTPS: the address must say so
  BUSY: 'busy', // the admin session is in use in the web interface
  HTTP: 'http', // any other HTTP error
});

export class WdError extends Error {
  /**
   * @param {string} kind one of ERROR_KINDS
   * @param {string} message English, for the logs (never contains a secret)
   * @param {object} [extra] { status }
   */
  constructor(kind, message, extra = {}) {
    super(message);
    this.name = 'WdError';
    this.kind = kind;
    Object.assign(this, extra);
  }
}

export const PATHS = Object.freeze({
  LOGIN: '/nas/v1/auth',
  LOGIN_LEGACY: '/cgi-bin/login_mgr.cgi',
  SYSINFO: '/xml/sysinfo.xml',
  SYSTEM: '/cgi-bin/system_mgr.cgi',
  STATUS: '/cgi-bin/status_mgr.cgi',
});

export const COMMANDS = Object.freeze({
  DEVICE_INFO: 'cgi_get_device_info',
  FIRMWARE: 'get_firm_v_xml',
  RESOURCE: 'resource',
  ALERTS: 'cgi_get_alert',
});

/** A session lost this soon after a login pauses the automatic logins this long. */
export const SESSION_PAUSE_MS = 15 * 60_000;

const NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ETIMEDOUT',
  'EPIPE',
]);

const header = (headers, name) => headers?.[name] ?? headers?.[name.toLowerCase()];

/** `name=value` pairs of the Set-Cookie headers of a response. */
export function parseSetCookie(headers) {
  const raw = header(headers, 'set-cookie');
  const lines = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const cookies = {};
  for (const line of lines) {
    const match = String(line).match(/^\s*([^=;\s]+)=([^;]*)/);
    if (match) {
      cookies[match[1]] = match[2].trim();
    }
  }
  return cookies;
}

const isRedirect = (status) => status >= 300 && status < 400;

export class WdClient {
  /**
   * @param {object} options
   * @param {string} options.url base URL (src/config.js parseAddress)
   * @param {string} options.username
   * @param {string} options.password
   * @param {Function} [options.request] HTTP seam (src/wd/http.js)
   * @param {() => number} [options.now]
   */
  constructor({ url, username, password, request = httpRequest, now = () => Date.now() }) {
    this.url = url;
    // The OS lowercases the user names; the web interface sends them so.
    this.username = username.toLowerCase();
    // Not enumerable: never serialized with the client (logs, JSON dumps).
    Object.defineProperty(this, 'password', { value: password, enumerable: false });
    Object.defineProperty(this, 'cookies', { value: null, writable: true, enumerable: false });
    this.request = request;
    this.now = now;
    this.loggedInAt = null;
    this.pausedUntil = 0;
  }

  get hasSession() {
    return this.cookies !== null;
  }

  headers(extra = {}) {
    const headers = { Accept: 'application/xml, text/xml, */*', ...extra };
    if (this.cookies) {
      headers.Cookie = Object.entries(this.cookies)
        .map(([name, value]) => `${name}=${value}`)
        .join('; ');
      if (this.cookies['WD-CSRF-TOKEN']) {
        headers['X-CSRF-Token'] = this.cookies['WD-CSRF-TOKEN'];
      }
    }
    return headers;
  }

  /** One HTTP exchange; network failures become UNREACHABLE errors. */
  async send(path, { method = 'GET', body, contentType, accept } = {}) {
    const target = new URL(path, this.url).toString();
    let response;
    try {
      response = await this.request(target, {
        method,
        headers: this.headers({
          ...(contentType ? { 'Content-Type': contentType } : {}),
          ...(accept ? { Accept: accept } : {}),
        }),
        body,
        // The NAS serves a self-signed certificate over HTTPS.
        insecure: true,
      });
    } catch (err) {
      if (NETWORK_CODES.has(err.code) || /socket hang up/i.test(err.message ?? '')) {
        throw new WdError(ERROR_KINDS.UNREACHABLE, `${path}: ${err.code ?? err.message}`);
      }
      throw new WdError(ERROR_KINDS.HTTP, `${path}: ${err.code ?? err.message}`);
    }
    if (this.cookies) {
      Object.assign(this.cookies, parseSetCookie(response.headers));
    }
    return response;
  }

  /** A redirection of the login to https:// means an HTTPS-only NAS. */
  static checkRedirect(path, response) {
    if (!isRedirect(response.status)) {
      return;
    }
    const location = String(header(response.headers, 'location') ?? '');
    if (/^https:/i.test(location)) {
      throw new WdError(ERROR_KINDS.HTTPS, `${path}: redirected to HTTPS`, {
        status: response.status,
      });
    }
  }

  /** Log in, OS 5 first, then the OS 3 path; keep the session cookies. */
  async login() {
    this.cookies = null;
    const encoded = Buffer.from(this.password, 'utf8').toString('base64');
    let response = await this.send(PATHS.LOGIN, {
      method: 'POST',
      body: JSON.stringify({ username: this.username, password: encoded }),
      contentType: 'application/json',
      accept: 'application/json',
    });
    let path = PATHS.LOGIN;
    WdClient.checkRedirect(path, response);
    if (response.status === 404 || response.status === 405) {
      path = PATHS.LOGIN_LEGACY;
      const form = new URLSearchParams({ cmd: 'wd_login', username: this.username, pwd: encoded });
      response = await this.send(path, {
        method: 'POST',
        body: form.toString(),
        contentType: 'application/x-www-form-urlencoded; charset=UTF-8',
      });
      WdClient.checkRedirect(path, response);
      if (response.status === 404) {
        throw new WdError(ERROR_KINDS.NOT_WD, 'no My Cloud OS login at this address', {
          status: 404,
        });
      }
    }
    if (response.status === 401 || response.status === 403) {
      throw new WdError(ERROR_KINDS.AUTH, `login refused (HTTP ${response.status})`, {
        status: response.status,
      });
    }
    if (response.status < 200 || response.status >= 300) {
      throw new WdError(ERROR_KINDS.HTTP, `${path}: HTTP ${response.status}`, {
        status: response.status,
      });
    }
    const cookies = parseSetCookie(response.headers);
    if (!cookies.PHPSESSID) {
      // My Cloud OS answers 200 without a session to a refused password on
      // some firmwares: no session cookie is a refusal.
      throw new WdError(ERROR_KINDS.AUTH, 'login refused (no session)');
    }
    this.cookies = cookies;
    this.loggedInAt = this.now();
  }

  /** Log in again after a refused session, unless sessions are lost too often. */
  async relogin({ manual }) {
    const now = this.now();
    if (!manual && this.loggedInAt !== null && now - this.loggedInAt < SESSION_PAUSE_MS) {
      // Taken over twice in a row: the user works in the web interface.
      this.cookies = null;
      this.pausedUntil = now + SESSION_PAUSE_MS;
      throw new WdError(ERROR_KINDS.BUSY, 'session taken over by the web interface, pausing');
    }
    await this.login();
  }

  /**
   * One XML document of the API; logs in first if needed, and again once when
   * the session was refused.
   * @param {string} path
   * @param {object} [options]
   * @param {string} [options.command] the `cmd` of a CGI (POST form)
   * @param {boolean} [options.manual] a request of the user: no pause
   * @returns {Promise<string>} the XML body
   */
  async xml(path, { command, manual = false, required = false } = {}) {
    // A session refused right after its own login means a refused password:
    // some firmwares answer 200 and a cookie to anyone, then the login page.
    let fresh = false;
    if (!this.cookies) {
      if (!manual && this.now() < this.pausedUntil) {
        throw new WdError(ERROR_KINDS.BUSY, 'automatic logins paused');
      }
      await this.login();
      fresh = true;
    }
    const exchange = () =>
      command
        ? this.send(path, {
            method: 'POST',
            body: new URLSearchParams({ cmd: command }).toString(),
            contentType: 'application/x-www-form-urlencoded; charset=UTF-8',
          })
        : this.send(path);
    // The login page instead of XML only tells a lost session on the required
    // document: an optional command a firmware lacks may answer any page.
    const lost = (r) =>
      r.status === 401 ||
      r.status === 403 ||
      isRedirect(r.status) ||
      (required && r.status === 200 && !isXml(r.body));
    let response = await exchange();
    WdClient.checkRedirect(path, response);
    if (lost(response)) {
      if (fresh) {
        this.cookies = null;
        throw new WdError(ERROR_KINDS.AUTH, `${path}: session refused right after the login`, {
          status: response.status,
        });
      }
      await this.relogin({ manual });
      response = await exchange();
      WdClient.checkRedirect(path, response);
      if (lost(response)) {
        this.cookies = null;
        throw new WdError(ERROR_KINDS.AUTH, `${path}: session refused after a new login`, {
          status: response.status,
        });
      }
    }
    if (response.status !== 200) {
      throw new WdError(ERROR_KINDS.HTTP, `${path}: HTTP ${response.status}`, {
        status: response.status,
      });
    }
    if (!isXml(response.body)) {
      throw new WdError(ERROR_KINDS.NOT_WD, `${path}: not XML`, { status: response.status });
    }
    return response.body;
  }

  /**
   * One complete read. The storage information is required; identity,
   * firmware, load and alerts are read independently, a part refused (a
   * firmware without the command) leaves its field null and its error in
   * `errors`. A NAS that stops answering fails the whole read.
   * @param {object} [options]
   * @param {boolean} [options.manual] a request of the user: no session pause
   * @returns {Promise<{ sysinfo: string, device: string|null, firmware: string|null,
   *   resource: string|null, alerts: string|null, errors: Record<string, string> }>}
   */
  async read({ manual = false } = {}) {
    if (manual) {
      this.pausedUntil = 0;
    }
    const sysinfo = await this.xml(PATHS.SYSINFO, { manual, required: true });
    const errors = {};
    const optional = async (name, path, command) => {
      try {
        return await this.xml(path, { command, manual });
      } catch (err) {
        if (
          err.kind === ERROR_KINDS.UNREACHABLE ||
          err.kind === ERROR_KINDS.AUTH ||
          err.kind === ERROR_KINDS.BUSY
        ) {
          throw err;
        }
        errors[name] = err.message;
        return null;
      }
    };
    // One request at a time: a small NAS answers the web interface too.
    const device = await optional('device', PATHS.SYSTEM, COMMANDS.DEVICE_INFO);
    const firmware = await optional('firmware', PATHS.SYSTEM, COMMANDS.FIRMWARE);
    const resource = await optional('resource', PATHS.STATUS, COMMANDS.RESOURCE);
    const alerts = await optional('alerts', PATHS.SYSTEM, COMMANDS.ALERTS);
    return { sysinfo, device, firmware, resource, alerts, errors };
  }
}
