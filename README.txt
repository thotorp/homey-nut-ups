Monitor a UPS from Homey through Network UPS Tools.

NUT is the standard way Linux, NAS boxes and routers talk to power hardware,
and it covers several thousand models from more than 170 manufacturers. If a
machine on your network already watches your UPS, this app reads it.

WHAT YOU GET

Every value the UPS reports becomes a capability with its own graph in
Insights: voltage in and out, current, frequency, load, power factor,
efficiency, battery charge and battery voltage. Readings your UPS does not
report are removed rather than shown as an empty field, so the device page
reflects your hardware and not a generic template.

Remaining runtime is shown in minutes. NUT reports it in seconds, which is
correct but hard to act on when the notification arrives at three in the
morning.

FLOWS

The UPS switched to battery - fires the moment mains power is lost, with
runtime and battery level as tags. There is no polling delay on the event
itself beyond your chosen interval.

The UPS returned to mains.

The UPS asks for a new battery - the RB flag means the battery no longer
holds its rated charge. Worth knowing months before an outage proves it.

UPS status changed, and a condition for whether the UPS is currently on
battery.

SWITCHABLE OUTLETS

Some models, such as Eaton's 5P series with PowerShare, have outlet groups
that can be switched independently. Turn this on in the device settings to
control them from a Flow - useful for shedding less important load during an
outage so the important equipment gets the rest of the battery.

It is off by default, because switching an outlet cuts power to whatever is
plugged into it. It also needs a NUT account with command rights; read-only
accounts, including Synology's built-in monuser, cannot run commands.

SETTING UP A SYNOLOGY NAS

Control Panel, Hardware & Power, UPS: enable network UPS server and add
Homey's IP address to the permitted list. The built-in account is monuser
with the password secret. The UPS is named ups.
