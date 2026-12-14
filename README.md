# WD My Cloud for Gladys Assistant

An external integration for [Gladys Assistant](https://gladysassistant.com)
that follows a Western Digital **My Cloud** NAS running **My Cloud OS 5** (EX2
Ultra, PR2100, PR4100, EX4100, DL2100, DL4100, Mirror Gen 2…) on the local
network: space used, disks and their temperature, volumes, and the alerts of the
NAS. The mycloud.com cloud is **not** needed and never contacted. Read only:
nothing is ever changed on the NAS.

> **Developed without the hardware: feedback welcome.** The integration follows
> the API that [J-shw/wdnas_client](https://github.com/J-shw/wdnas_client)
> reads on a My Cloud EX2 Ultra (OS 5.31). Tell us how it goes with yours in the
> [issues](https://github.com/guim31/gladys-wd-mycloud/issues).

User documentation: [English](docs/en.md) · [Français](docs/fr.md) ·
[Deutsch](docs/de.md) · [Español](docs/es.md).

## Features

- One device, the NAS: online, space used and free (%), CPU and memory load
  (%), firmware version; per volume a state and an alert; per disk bay a
  temperature, a state and an alert.
- Scene triggers: **Disk problem** (too hot, not detected, unhealthy, failed;
  filter by bay), **Volume problem** (locked, not mounted), **NAS alert** (a new
  alert of My Cloud OS: fan, temperature, volume full…; filter by level) and
  **NAS unreachable**.
- A dashboard widget: space used, CPU, memory, hottest disk, then the disks and
  volumes, the problems first, and a Refresh button; every optional block can
  be hidden.
- A **Test the connection** action.
- Feature names, states and messages in English, French, German and Spanish.

## Requirements

- Gladys Assistant **5.1.0** or later.
- A My Cloud NAS with My Cloud OS 5 reachable from Gladys (OS 3 is tried too,
  without guarantee; My Cloud Home is not supported).
- Its **admin** account and local password.

## Installation

In Gladys: **Integrations → Install from GitHub**, then enter
`https://github.com/guim31/gladys-wd-mycloud`. Fill in the address of the NAS
and the admin password, then add the NAS from the **Discover** tab.

## How it works

The integration logs in to the web interface of the NAS like a browser
(`POST /nas/v1/auth`, the OS 3 `login_mgr.cgi` when that path does not
exist), keeps the session cookie, and reads at the chosen interval (2 minutes
by default, 1 to 10):

| Request                                    | Gives                                 |
| ------------------------------------------ | ------------------------------------- |
| `GET /xml/sysinfo.xml`                     | disks, volumes, total and used space  |
| `system_mgr.cgi` `cmd=cgi_get_device_info` | serial number (device identity), name |
| `system_mgr.cgi` `cmd=get_firm_v_xml`      | firmware version                      |
| `status_mgr.cgi` `cmd=resource`            | CPU and memory load                   |
| `system_mgr.cgi` `cmd=cgi_get_alert`       | the alerts of the NAS                 |

The admin account of My Cloud OS holds one web session at a time: the session
is kept between reads, and when it is lost again soon after a login (the user
works in the web interface), the automatic logins pause for 15 minutes. A
refused password is never retried on the timer. Only the changed values are
sent to Gladys; the scene events fire on transitions and survive a restart
(their state lives in `/data`).

## Checked, and what was not

Checked: the unit tests (fake Gladys of the SDK and an in-memory NAS that
reproduces both logins, the session cookie, the takeover by the web interface,
an HTTPS-only NAS, a wrong password and a NAS switched off), the conformity of
the device with the Gladys core, and the Docker image under the constraints of
the Gladys sandbox.

Not checked: a real My Cloud. The XML fixtures are rebuilt from the element
names wdnas_client reads, with invented values (see
[`test/fixtures/wd/README.md`](test/fixtures/wd/README.md)). The exclusive
admin session comes from the documentation of
[ha-mycloud](https://github.com/J-shw/ha-mycloud); the alert levels from the
numbering of the My Cloud alert codes.

## Limitations

- No fan speed, no system temperature and no "update available" on OS 5: the
  API used gives none of them (fan failures and overheating still come as NAS
  alerts).
- The space is the total of all the volumes.
- One NAS per installation.

## Development

```bash
npm ci
npm run format:check
npm run lint
npm test
npx -y github:GladysAssistant/integration-store .
```

The tests use the fake Gladys of the SDK (`@gladysassistant/integration-sdk/testing`)
and an in-memory NAS ([`test/helpers/fakeWd.js`](test/helpers/fakeWd.js)).
See [`CLAUDE.md`](CLAUDE.md) for the project rules.

### Releasing

Describe the changes under `## [Unreleased]` in [`CHANGELOG.md`](CHANGELOG.md),
then open **Actions → Release → Run workflow** and pick `patch`, `minor` or
`major`: the workflow bumps the version everywhere, moves the changelog
section, pushes the `vX.Y.Z` tag, builds the multi-arch image to `ghcr.io` and
publishes the GitHub Release.

> Prefer the terminal? `git tag v1.0.0 && git push --tags` triggers the same
> build and Release, but does **not** touch `package.json`, `CHANGELOG.md` or
> the manifest: bump `version` in `package.json` and in
> `gladys-assistant-integration.json` (with the `docker_image` tag) and commit
> it **before** tagging.

## Credits

- [J-shw/wdnas_client](https://github.com/J-shw/wdnas_client) (MIT): the
  documentation of the endpoints (OS 5 and OS 3 logins, `sysinfo.xml`, the CGI
  commands) and the element names of their answers. Rewritten in JavaScript, no
  code copied.
- [J-shw/ha-mycloud](https://github.com/J-shw/ha-mycloud) (GPL-3.0), the Home
  Assistant integration built on it: **read only** for the features worth
  showing and the one-session limit of the admin account. No code copied.
- The architecture and the conformity tests follow
  [gladys-ugreen-nas](https://github.com/guim31/gladys-ugreen-nas), started from
  the official
  [integration template](https://github.com/GladysAssistant/integration-template-js).
- Cover: the WD logo, from
  [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Western_Digital_logo.svg)
  (public domain, simple geometry and text), a trademark of Western Digital.

## Disclaimer

This project is not affiliated with, endorsed or sponsored by Western Digital
or by any of the projects above. WD, My Cloud and the WD logo are trademarks of
Western Digital. Use it at your own risk; it only reads from the NAS.

## License

Apache-2.0
