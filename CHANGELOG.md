# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-14

### Added

- WD My Cloud NAS (My Cloud OS 5) on the local network, without mycloud.com: one
  device with online, space used and free, CPU and memory load, firmware
  version, and per volume a state and an alert, per disk bay a temperature, a
  state and an alert.
- Scene triggers: disk problem (filter by bay), volume problem, new NAS alert
  (filter by level) and NAS unreachable.
- A dashboard widget: space used, CPU, memory, hottest disk, disks and volumes
  with the problems first, a Refresh button; optional blocks can be hidden.
- A "Test the connection" action.
- Texts in English, French, German and Spanish; documentation in the four
  languages.

[Unreleased]: https://github.com/guim31/gladys-wd-mycloud/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-wd-mycloud/releases/tag/v1.0.0
