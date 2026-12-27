# UPS (NUT) for Homey

<p align="center">
  <img src="docs/images/overview.png" alt="UPS (NUT) for Homey: a NUT server watches the UPS and Homey reads it over the network" width="100%">
</p>

<p>
  <a href="https://homey.app/a/com.thomastorp.nut-ups/test/"><img src="docs/images/badge-homey.svg" alt="Homey: test version"></a>
  <img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fthotorp%2Fhomey-nut-ups%2Fmain%2Fapp.json&query=%24.version&label=version&color=2ea44f" alt="App version">
  <img src="https://img.shields.io/badge/Homey%20Pro-%E2%89%A5%2012.2.0-475569" alt="Requires Homey Pro 12.2.0 or newer">
  <a href="#synology-nas"><img src="https://img.shields.io/badge/Synology-supported-B5B5B6?logo=synology&logoColor=white" alt="Synology: supported"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT"></a>
</p>

**[Installation](#installation)** · **[Screenshots](#screenshots)** · **[Flow cards](#flow-cards)** · **[Synology NAS](#synology-nas)** · **[Switchable outlets](#switchable-outlets)** · **[Development](#development)**

**UPS (NUT) for Homey** monitors a UPS through
[Network UPS Tools](https://networkupstools.org/). NUT is the standard way Linux, NAS boxes
and routers talk to power hardware, and it covers several thousand models from more than
170 manufacturers.

> [!IMPORTANT]
> You need a machine on your network that already watches the UPS with NUT, such as a
> Synology NAS. The app reads that server. It does not connect to the UPS itself.

## Highlights

- **Power cuts as triggers.** With remaining runtime and battery level as tags.
- **Runtime in minutes.** NUT reports it in seconds, which is correct but hard to act on when
  the notification arrives at three in the morning.
- **All the readings.** Voltage in and out, current, frequency, load, power, power factor,
  efficiency, battery charge and battery voltage, each with its own graph in Insights.
- **Only what your UPS has.** Readings it does not report are removed rather than shown as
  empty fields.
- **Switchable outlets** on models that have them.

## Installation

1. Install the [test version from the Homey App Store](https://homey.app/a/com.thomastorp.nut-ups/test/).
2. Add the device and enter the address of the NUT server. The defaults are port 3493, UPS
   name `ups` and account `monuser`.

### Synology NAS

1. Open **Control Panel**, **Hardware & Power**, **UPS**.
2. Enable the network UPS server and add Homey's IP address to the permitted
   list.
3. In Homey, use the built-in account `monuser` with the password `secret`. The
   UPS is named `ups`.

### Switchable outlets

Some models, such as Eaton's 5P series with PowerShare, have outlet groups that
can be switched independently. Turn on **Enable outlet switching** in the device
settings to control them from a Flow, for example to shed less important load
during an outage.

It is off by default, because switching an outlet cuts power to whatever is
plugged into it. It also needs a NUT account with command rights. Read-only
accounts, including Synology's `monuser`, cannot run commands.

## Screenshots

<p>
  <a href="docs/screenshots/device.png"><img src="docs/screenshots/device.png" alt="Live readings from an Eaton 5P 1550" width="250"></a>
</p>

Live readings from an Eaton 5P 1550.

## Flow cards

| Type | Card |
| --- | --- |
| Trigger | The UPS switched to battery (runtime and battery level as tags) |
| Trigger | The UPS returned to mains |
| Trigger | UPS status changed |
| Trigger | The UPS asks for a new battery |
| Condition | The UPS is / is not on battery |
| Action | Turn a PowerShare outlet on or off |

"Asks for a new battery" is the RB flag: the battery no longer holds its rated
charge. Worth knowing months before an outage proves it.

## Development

```bash
npm test
homey app validate --level publish
homey app install
```

The app and driver images are generated without external dependencies:

```bash
node tools/make-icons.js
```

Version history is in [.homeychangelog.json](.homeychangelog.json).

## Disclaimer

This is a community project. It is not made by, affiliated with or endorsed by the Network UPS Tools project or any UPS manufacturer.
Product names and logos belong to their owners and are used only to show what the app
works with. The Homey logo is a trademark of Athom B.V.

## License

MIT, see [LICENSE](LICENSE).
