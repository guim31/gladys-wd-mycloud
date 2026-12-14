// -----------------------------------------------------------------------------
// An in-memory My Cloud NAS behind the HTTP seam of src/wd/http.js: the login
// of OS 5 (/nas/v1/auth, JSON, base64 password) or of OS 3 (login_mgr.cgi,
// form, CSRF token), the PHPSESSID session (one at a time for the admin
// account, as the web interface behaves), /xml/sysinfo.xml and the CGI
// commands the client reads, rendered from the fixtures of test/fixtures/wd/.
// Failure modes: switched off, wrong password, session taken over by the web
// interface, HTTPS only, another web server at the address.
// -----------------------------------------------------------------------------

import { readFileSync } from 'node:fs';

export const USERNAME = 'admin';
export const PASSWORD = 'S3cret pass!';

const fixture = (name) => readFileSync(new URL(`../fixtures/wd/${name}`, import.meta.url), 'utf8');

export const FIXTURES = {
  sysinfo: fixture('sysinfo.xml'),
  device: fixture('device-info.xml'),
  firmware: fixture('firmware.xml'),
  resource: fixture('resource.xml'),
  alerts: fixture('alerts.xml'),
};

const LOGIN_PAGE =
  '<!DOCTYPE html><html><head><title>WD My Cloud</title></head><body></body></html>';

const networkError = (code) => Object.assign(new Error(`connect ${code}`), { code });

/** Replace the text of `<tag>` inside the `<disk id="bay">` (or `<vol id>`) block. */
function setInBlock(xml, block, id, tag, value) {
  const pattern = new RegExp(`(<${block} id="${id}">[\\s\\S]*?<${tag}>)[^<]*(</${tag}>)`);
  if (!pattern.test(xml)) {
    throw new Error(`no <${tag}> in ${block} ${id}`);
  }
  return xml.replace(pattern, `$1${value}$2`);
}

export class FakeWd {
  constructor({ os = 5, origin = 'http://192.0.2.50' } = {}) {
    this.os = os;
    this.origin = origin;
    this.xml = { ...FIXTURES };
    this.sessions = new Set();
    this.sessionCounter = 0;
    this.logins = 0;
    this.requests = [];
    /** null | 'down' | 'timeout' | 'https' | 'not_wd' */
    this.failure = null;
    /** What a request without a valid session gets: 401, 'html' or 302. */
    this.expiredAs = 'html';
    /** A refused password: 401, 200 without a session, or 200 with an anonymous cookie. */
    this.refusedAs = 401;
    /** Commands answering HTTP 500, and commands answering a 200 HTML page. */
    this.missingCommands = new Set();
    this.htmlCommands = new Set();
  }

  // --- Changes, as the NAS would show them ---------------------------------------

  setDisk(bay, fields) {
    for (const [tag, value] of Object.entries(fields)) {
      this.xml.sysinfo = setInBlock(this.xml.sysinfo, 'disk', bay, tag, value);
    }
  }

  setVolume(id, fields) {
    for (const [tag, value] of Object.entries(fields)) {
      this.xml.sysinfo = setInBlock(this.xml.sysinfo, 'vol', id, tag, value);
    }
  }

  setCpu(percent) {
    this.xml.resource = this.xml.resource.replace(/<cpu>[^<]*<\/cpu>/, `<cpu>${percent}%</cpu>`);
  }

  setUsed(used) {
    this.xml.sysinfo = this.xml.sysinfo.replace(
      /<total_used_size>[^<]*<\/total_used_size>/,
      `<total_used_size>${used}</total_used_size>`,
    );
  }

  addAlert({ code, seq, level = '', msg, desc = '', time = '1765100000' }) {
    this.xml.alerts = this.xml.alerts.replace(
      '</config>',
      `\t<alerts>\n\t\t<code>${code}</code>\n\t\t<seq_num>${seq}</seq_num>\n\t\t<level>${level}</level>\n` +
        `\t\t<msg>${msg}</msg>\n\t\t<desc>${desc}</desc>\n\t\t<time>${time}</time>\n\t</alerts>\n</config>`,
    );
  }

  /** Someone logs in to the web interface with the admin account: our session ends. */
  takeOver() {
    this.sessions.clear();
  }

  // --- HTTP ------------------------------------------------------------------------

  newSession() {
    // One web session at a time for the admin account.
    this.sessions.clear();
    this.sessionCounter += 1;
    const id = `sess${String(this.sessionCounter).padStart(8, '0')}`;
    this.sessions.add(id);
    this.logins += 1;
    return id;
  }

  cookiesOf(headers) {
    const cookies = {};
    for (const part of String(headers?.Cookie ?? '').split(';')) {
      const [name, ...rest] = part.trim().split('=');
      if (name) {
        cookies[name] = rest.join('=');
      }
    }
    return cookies;
  }

  refuse() {
    if (this.refusedAs === 'anonymous') {
      // PHP hands a session cookie to any visitor; it is just not logged in.
      return {
        status: 200,
        headers: { 'set-cookie': ['PHPSESSID=anonymous; path=/'] },
        body: '{}',
      };
    }
    return this.refusedAs === 401
      ? { status: 401, headers: {}, body: '{"error":"unauthorized"}' }
      : { status: 200, headers: {}, body: '{}' };
  }

  login(body, form) {
    const username = form ? form.get('username') : JSON.parse(body).username;
    const encoded = form ? form.get('pwd') : JSON.parse(body).password;
    const password = Buffer.from(String(encoded ?? ''), 'base64').toString('utf8');
    if (username !== USERNAME || password !== PASSWORD) {
      return this.refuse();
    }
    const id = this.newSession();
    const cookies = [`PHPSESSID=${id}; path=/`];
    if (this.os === 3) {
      cookies.push(`WD-CSRF-TOKEN=csrf-${id}; path=/`);
    }
    return {
      status: 200,
      headers: { 'set-cookie': cookies },
      body: this.os === 3 ? '<config><res>1</res></config>' : '{}',
    };
  }

  expired() {
    if (this.expiredAs === 401) {
      return { status: 401, headers: {}, body: '' };
    }
    if (this.expiredAs === 302) {
      return { status: 302, headers: { location: '/' }, body: '' };
    }
    return { status: 200, headers: { 'content-type': 'text/html' }, body: LOGIN_PAGE };
  }

  async handle(url, { method = 'GET', headers = {}, body } = {}) {
    const target = new URL(url);
    this.requests.push({ method, path: target.pathname, body });
    if (this.failure === 'down') {
      throw networkError('EHOSTUNREACH');
    }
    if (this.failure === 'timeout') {
      throw networkError('ETIMEDOUT');
    }
    if (this.failure === 'https' && target.protocol === 'http:') {
      return { status: 301, headers: { location: `https://${target.host}/` }, body: '' };
    }
    if (this.failure === 'not_wd') {
      return { status: 404, headers: {}, body: '<html>Not found</html>' };
    }
    const path = target.pathname;
    if (path === '/nas/v1/auth') {
      return this.os === 5 && method === 'POST'
        ? this.login(body, null)
        : { status: 404, headers: {}, body: '' };
    }
    if (path === '/cgi-bin/login_mgr.cgi' && method === 'POST') {
      const form = new URLSearchParams(body);
      return form.get('cmd') === 'wd_login'
        ? this.login(body, form)
        : { status: 400, headers: {}, body: '' };
    }
    const cookies = this.cookiesOf(headers);
    if (!this.sessions.has(cookies.PHPSESSID)) {
      return this.expired();
    }
    if (this.os === 3 && headers['X-CSRF-Token'] !== `csrf-${cookies.PHPSESSID}`) {
      return this.expired();
    }
    const ok = (xml) => ({ status: 200, headers: { 'content-type': 'text/xml' }, body: xml });
    if (path === '/xml/sysinfo.xml' && method === 'GET') {
      return ok(this.xml.sysinfo);
    }
    const command = method === 'POST' ? new URLSearchParams(body).get('cmd') : null;
    if (this.missingCommands.has(command)) {
      return { status: 500, headers: {}, body: '' };
    }
    if (this.htmlCommands.has(command)) {
      return { status: 200, headers: { 'content-type': 'text/html' }, body: LOGIN_PAGE };
    }
    if (path === '/cgi-bin/system_mgr.cgi') {
      const answer = {
        cgi_get_device_info: this.xml.device,
        get_firm_v_xml: this.xml.firmware,
        cgi_get_alert: this.xml.alerts,
      }[command];
      if (answer) {
        return ok(answer);
      }
    }
    if (path === '/cgi-bin/status_mgr.cgi' && command === 'resource') {
      return ok(this.xml.resource);
    }
    return { status: 404, headers: {}, body: '' };
  }
}

/** The HTTP seam over fake NAS by origin; anything else is unreachable. */
export function createNetwork(byOrigin) {
  return {
    async request(url, options) {
      const target = new URL(url);
      const plain = `http://${target.host}`;
      const nas = byOrigin[target.origin] ?? byOrigin[plain];
      if (!nas) {
        throw networkError('EHOSTUNREACH');
      }
      return nas.handle(url, options);
    },
  };
}
