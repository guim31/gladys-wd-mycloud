// -----------------------------------------------------------------------------
// The one function that talks to the network: an HTTP(S) request on
// node:http / node:https. Not on fetch: fetch cannot accept the self-signed
// certificate a My Cloud serves over HTTPS, node:https can, per request; and
// fetch follows redirects, which must be seen here (an HTTPS-only NAS).
//
// The client takes this function as a parameter: the tests replace it with an
// in-memory NAS (test/helpers/fakeWd.js). (Adapted from
// guim31/gladys-ugreen-nas.)
// -----------------------------------------------------------------------------

import http from 'node:http';
import https from 'node:https';

// The XML answers of a My Cloud weigh a few kB.
export const MAX_BODY_BYTES = 4 * 1024 * 1024;

/**
 * @param {string} url absolute URL
 * @param {object} [options]
 * @param {'GET'|'POST'} [options.method]
 * @param {Record<string, string>} [options.headers]
 * @param {string} [options.body]
 * @param {boolean} [options.insecure] accept a certificate that does not verify (HTTPS only)
 * @param {number} [options.timeoutMs]
 * @returns {Promise<{ status: number, headers: Record<string, string>, body: string }>}
 */
export function httpRequest(
  url,
  { method = 'GET', headers = {}, body, insecure = false, timeoutMs = 15_000 } = {},
) {
  const target = new URL(url);
  const isHttps = target.protocol === 'https:';

  return new Promise((resolveRaw, rejectRaw) => {
    // `timeout` is an idle timeout: a response that drips forever is cut at
    // twice the delay all the same.
    let deadline = null;
    const resolve = (value) => {
      clearTimeout(deadline);
      resolveRaw(value);
    };
    const reject = (error) => {
      clearTimeout(deadline);
      rejectRaw(error);
    };
    const request = (isHttps ? https : http).request(
      target,
      {
        method,
        headers:
          body === undefined ? headers : { ...headers, 'Content-Length': Buffer.byteLength(body) },
        timeout: timeoutMs,
        ...(isHttps ? { rejectUnauthorized: !insecure } : {}),
      },
      (response) => {
        const chunks = [];
        let size = 0;
        response.on('data', (chunk) => {
          size += chunk.length;
          if (size > MAX_BODY_BYTES) {
            const error = new Error('Response too large');
            error.code = 'ERESPONSETOOLARGE';
            request.destroy(error);
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () =>
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
        response.on('error', reject);
      },
    );
    request.on('timeout', () => {
      const error = new Error(`Timed out after ${timeoutMs} ms`);
      error.code = 'ETIMEDOUT';
      request.destroy(error);
    });
    request.on('error', reject);
    deadline = setTimeout(() => {
      const error = new Error(`No complete answer after ${timeoutMs * 2} ms`);
      error.code = 'ETIMEDOUT';
      request.destroy(error);
    }, timeoutMs * 2);
    deadline.unref?.();
    if (body !== undefined) {
      request.write(body);
    }
    request.end();
  });
}
