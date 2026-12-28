'use strict';

const Homey = require('homey');
const { NutClient, NutError, DEFAULT_PORT } = require('../../lib/nut-client');
const { mapVariables, parseStatus } = require('../../lib/ups-mapping');

// How many polls in a row must fail before the device is marked unavailable.
// A single miss is usually a network hiccup, and a device that flickers between
// available and not makes flows that react to it useless.
const FEIL_FOR_UTILGJENGELIG = 3;

// Measurements that vary between models. NUT only exposes what the driver
// actually gets out of the UPS, so an Eaton 5P lacks battery temperature while a
// larger model has it. The order here decides nothing: that is controlled by
// drivers[].capabilities in app.json.
const VALGFRIE = [
  'measure_temperature', 'measure_efficiency', 'measure_power_factor',
  'measure_battery_voltage', 'measure_battery_runtime',
  'measure_frequency.input', 'measure_frequency.output',
  'measure_current.input', 'measure_current.output',
  'measure_voltage.input', 'measure_voltage.output',
  'outlet_1', 'outlet_2',
];

class UpsDevice extends Homey.Device {
  async onInit() {
    this.feil = 0;
    // Previous state, so that the cards fire on transitions and not on every
    // single poll. null means "do not know yet": the first poll after a restart
    // should not report a power outage that has not happened.
    this.forrige = { paBatteri: null, status: null, byttBatteri: null };

    // The outlets are switches only if the user has said yes. Otherwise they are
    // readable status values: cutting the power to something is not something an
    // app should invite you to do by accident.
    this.registerCapabilityListener('outlet_1', (v) => this.settOttak(1, v));
    this.registerCapabilityListener('outlet_2', (v) => this.settOttak(2, v));

    await this._startPolling();
  }

  _innstillinger() {
    const s = this.getSettings();
    return {
      host: s.host,
      port: Number(s.port) || DEFAULT_PORT,
      username: s.username || null,
      password: s.password || null,
      upsName: s.ups_name || 'ups',
      intervall: Math.max(5, Number(s.poll_interval) || 30),
      uttakTillatt: !!s.allow_outlet_control,
    };
  }

  async _startPolling() {
    this._stoppPolling();
    const { intervall } = this._innstillinger();
    await this._poll();
    this.timer = this.homey.setInterval(() => this._poll().catch(() => {}), intervall * 1000);
  }

  _stoppPolling() {
    if (this.timer) {
      this.homey.clearInterval(this.timer);
      this.timer = null;
    }
  }

  /**
   * Opens a connection per poll instead of keeping one open.
   * upsd cuts idle sessions, and a reused socket that the server has already
   * closed fails in a way that is hard to tell apart from the UPS being
   * gone. A new connection costs ~100 ms and is always unambiguous.
   */
  async _medKlient(arbeid) {
    const { host, port, username, password, upsName } = this._innstillinger();
    const klient = new NutClient({ host, port, username, password });
    try {
      await klient.connect();
      await klient.login(upsName);
      return await arbeid(klient, upsName);
    } finally {
      await klient.disconnect().catch(() => {});
    }
  }

  async _poll() {
    try {
      const vars = await this._medKlient((k, navn) => k.listVars(navn));
      const sprak = this.homey.i18n.getLanguage() === 'no' ? 'no' : 'en';
      const verdier = mapVariables(vars, sprak);

      for (const [cap, verdi] of Object.entries(verdier)) {
        if (!this.hasCapability(cap)) continue;
        await this.setCapabilityValue(cap, verdi).catch((e) =>
          this.error(`Could not set ${cap}:`, e.message));
      }

      // Capabilities the UPS does not report are removed entirely. An Eaton 5P
      // reports no battery temperature and a small APC has no outlets:
      // a tile that sits empty with a dash is worse than no tile.
      await this._ryddKapabiliteter(verdier);

      await this._utlosKort(vars, verdier);

      this.feil = 0;
      if (!this.getAvailable()) await this.setAvailable();
    } catch (err) {
      this.feil += 1;
      this.error(`Poll failed (${this.feil}):`, err.message);
      if (this.feil >= FEIL_FOR_UTILGJENGELIG && this.getAvailable()) {
        const grunn = err instanceof NutError && err.code
          ? this.homey.__('error.nut_code', { code: err.code })
          : err.message;
        await this.setUnavailable(grunn).catch(() => {});
      }
    }
  }

  async _utlosKort(vars, verdier) {
    const app = this.homey.app;
    const flagg = parseStatus(vars['ups.status']);
    const paBatteri = verdier.alarm_on_battery === true;
    const status = verdier.ups_status;

    if (this.forrige.paBatteri !== null && paBatteri !== this.forrige.paBatteri) {
      const kort = paBatteri ? app.trigger.onBattery : app.trigger.onLine;
      const tokens = paBatteri
        ? {
            runtime: Number(verdier.measure_battery_runtime) || 0,
            battery: Number(verdier.measure_battery) || 0,
          }
        : {};
      await kort.trigger(this, tokens).catch((e) => this.error('Trigger failed:', e.message));
    }
    this.forrige.paBatteri = paBatteri;

    if (this.forrige.status !== null && status !== this.forrige.status) {
      await app.trigger.statusChanged.trigger(this, { status })
        .catch((e) => this.error('Trigger failed:', e.message));
    }
    this.forrige.status = status;

    if (this.forrige.byttBatteri === false && flagg.replaceBattery) {
      await app.trigger.replaceBattery.trigger(this, {})
        .catch((e) => this.error('Trigger failed:', e.message));
    }
    this.forrige.byttBatteri = flagg.replaceBattery;
  }

  async _ryddKapabiliteter(verdier) {
    for (const cap of VALGFRIE) {
      const finnes = cap in verdier;
      if (!finnes && this.hasCapability(cap)) {
        await this.removeCapability(cap).catch(() => {});
        // The Insights log does not go away with the capability. It has to be
        // cleaned up manually with `homey api insights delete-log` if it bothers you.
        this.log(`Removed ${cap}: the UPS does not report it`);
      }
      if (finnes && !this.hasCapability(cap)) {
        await this.addCapability(cap).catch(() => {});
        this.log(`Added ${cap}`);
      }
    }
  }

  /** Called both from the capability listener and from the flow card. */
  async settOttak(nummer, pa) {
    const { uttakTillatt } = this._innstillinger();
    if (!uttakTillatt) {
      throw new Error(this.homey.__('error.outlet_disabled'));
    }
    const kommando = `outlet.${nummer}.load.${pa ? 'on' : 'off'}`;
    try {
      await this._medKlient((k, navn) => k.runCommand(navn, kommando));
    } catch (err) {
      if (err instanceof NutError && err.code === 'ACCESS-DENIED') {
        // Synology's monuser has read access only. The error message has to say
        // why, otherwise it looks as if the app is broken.
        throw new Error(this.homey.__('error.access_denied'));
      }
      throw err;
    }
  }

  async onSettings({ changedKeys }) {
    // Address, port, login and interval require a new polling cycle.
    if (changedKeys.some((k) => k !== 'allow_outlet_control')) {
      this.homey.setTimeout(() => this._startPolling().catch((e) => this.error(e)), 500);
    }
  }

  async onDeleted() {
    this._stoppPolling();
  }
}

module.exports = UpsDevice;
