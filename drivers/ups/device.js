'use strict';

const Homey = require('homey');
const { NutClient, NutError, DEFAULT_PORT } = require('../../lib/nut-client');
const { mapVariables, parseStatus } = require('../../lib/ups-mapping');

// Hvor mange pollinger pa rad som ma feile for enheten merkes utilgjengelig.
// En enkelt bom er som regel et nettverkshikk, og en enhet som blafrer mellom
// tilgjengelig og ikke gjor flows som reagerer pa den ubrukelige.
const FEIL_FOR_UTILGJENGELIG = 3;

// Malinger som varierer mellom modeller. NUT eksponerer bare det driveren
// faktisk far ut av UPS-en, sa en Eaton 5P mangler batteritemperatur mens en
// storre modell har den. Rekkefolgen her bestemmer ingenting - den styres av
// drivers[].capabilities i app.json.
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
    // Forrige tilstand, slik at kortene utloses pa overganger og ikke pa
    // hver eneste poll. null betyr "vet ikke enna" - forste poll etter en
    // omstart skal ikke melde et strombrudd som ikke har skjedd.
    this.forrige = { paBatteri: null, status: null, byttBatteri: null };

    // Uttakene er brytere bare hvis brukeren har sagt ja. Ellers er de
    // lesbare statusverdier - a kutte strommen til noe er ikke noe en app
    // skal invitere til ved et uhell.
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
   * Apner en forbindelse per poll framfor a holde en apen.
   * upsd kutter inaktive okter, og en gjenbrukt sokkel som serveren allerede
   * har lukket feiler pa en mate som er vanskelig a skille fra at UPS-en er
   * borte. En ny tilkobling koster ~100 ms og er alltid entydig.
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
          this.error(`Kunne ikke sette ${cap}:`, e.message));
      }

      // Kapabiliteter UPS-en ikke rapporterer fjernes helt. En Eaton 5P
      // melder ingen batteritemperatur og en liten APC har ingen uttak -
      // en rute som star tom med en strek er verre enn ingen rute.
      await this._ryddKapabiliteter(verdier);

      await this._utlosKort(vars, verdier);

      this.feil = 0;
      if (!this.getAvailable()) await this.setAvailable();
    } catch (err) {
      this.feil += 1;
      this.error(`Poll feilet (${this.feil}):`, err.message);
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
      await kort.trigger(this, tokens).catch((e) => this.error('Trigger feilet:', e.message));
    }
    this.forrige.paBatteri = paBatteri;

    if (this.forrige.status !== null && status !== this.forrige.status) {
      await app.trigger.statusChanged.trigger(this, { status })
        .catch((e) => this.error('Trigger feilet:', e.message));
    }
    this.forrige.status = status;

    if (this.forrige.byttBatteri === false && flagg.replaceBattery) {
      await app.trigger.replaceBattery.trigger(this, {})
        .catch((e) => this.error('Trigger feilet:', e.message));
    }
    this.forrige.byttBatteri = flagg.replaceBattery;
  }

  async _ryddKapabiliteter(verdier) {
    for (const cap of VALGFRIE) {
      const finnes = cap in verdier;
      if (!finnes && this.hasCapability(cap)) {
        await this.removeCapability(cap).catch(() => {});
        // Insights-loggen folger ikke med kapabiliteten ut. Den ma ryddes
        // manuelt med `homey api insights delete-log` om den plager deg.
        this.log(`Fjernet ${cap} - UPS-en rapporterer den ikke`);
      }
      if (finnes && !this.hasCapability(cap)) {
        await this.addCapability(cap).catch(() => {});
        this.log(`La til ${cap}`);
      }
    }
  }

  /** Kalles bade fra kapabilitetslytteren og fra flowkortet. */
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
        // Synologys monuser har kun leserettigheter. Feilmeldingen ma si
        // hvorfor, ellers ser det ut som appen er odelagt.
        throw new Error(this.homey.__('error.access_denied'));
      }
      throw err;
    }
  }

  async onSettings({ changedKeys }) {
    // Adresse, port, innlogging og intervall krever ny polling-syklus.
    if (changedKeys.some((k) => k !== 'allow_outlet_control')) {
      this.homey.setTimeout(() => this._startPolling().catch((e) => this.error(e)), 500);
    }
  }

  async onDeleted() {
    this._stoppPolling();
  }
}

module.exports = UpsDevice;
