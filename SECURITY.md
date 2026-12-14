# Security policy

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub instead: open the **Security** tab of this
repository, then **Report a vulnerability**.

No such button? Private reporting is not enabled yet: open an issue that only
asks the maintainers for a private contact, without any detail of the problem,
and send the report there.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords and addresses first).

The fix ships as a new version of the integration, and the advisory is
published once users can update.

## Supported versions

Only the latest release receives security fixes: update the integration from
Gladys before reporting a problem.

## Scope

In scope: the code of this repository and the Docker image it publishes.

What the integration handles:

- **Secrets**: the admin password of the NAS, kept by Gladys in the
  integration configuration and sent only to the NAS, base64-encoded as its web
  interface does (plain HTTP unless the address starts with `https://`). The
  session cookie stays in memory. Neither is ever logged or written to disk.
- **`/data`**: one JSON file (`wd-mycloud-state.json`) with the serial number
  of the NAS, the last state of each disk and volume and the ids of the NAS
  alerts already announced, so that a restart does not repeat a scene event.
  No secret.
- **Network**: HTTP(S) requests to the address of the NAS only, read only
  (login, `/xml/sysinfo.xml` and four read commands of the CGI). The
  self-signed certificate of the NAS is accepted over HTTPS without
  verification, as over plain HTTP the password can then be read by whoever
  controls the local network between Gladys and the NAS. No cloud service is
  contacted.

Out of scope: Gladys Assistant itself (see its
[security policy](https://github.com/GladysAssistant/Gladys/security/policy)),
and the NAS and its firmware.
