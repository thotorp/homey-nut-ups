# UPS (NUT) for Homey

Monitor a UPS from Homey through [Network UPS Tools](https://networkupstools.org/).

NUT is the standard way Linux, NAS boxes and routers talk to power hardware, and
it covers several thousand models from more than 170 manufacturers. If a machine
on your network already watches your UPS, this app reads it.

## Install

Test version in the Homey App Store:
<https://homey.app/a/com.thomastorp.nut-ups/test/>

## Screenshots

<p>
  <a href="docs/screenshots/device.png"><img src="docs/screenshots/device.png" alt="Live readings from an Eaton 5P 1550" width="250"></a>
</p>

## Features

- Voltage in and out, current, frequency, load, power, power factor, efficiency,
  battery charge and battery voltage, each with its own graph in Insights
- Readings your UPS does not report are removed rather than shown as empty
  fields, so the device page reflects your hardware
- Remaining runtime in minutes. NUT reports it in seconds, which is correct but
  hard to act on when the notification arrives at three in the morning
- Switchable outlets on models that have them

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

## Setup

Add the device and enter the address of the NUT server. The defaults are port
3493, UPS name `ups` and account `monuser`.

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

## License

MIT, see [LICENSE](LICENSE).
