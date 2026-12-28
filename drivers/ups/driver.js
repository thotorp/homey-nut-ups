'use strict';

const Homey = require('homey');
const { NutClient, DEFAULT_PORT } = require('../../lib/nut-client');

class UpsDriver extends Homey.Driver {
  async onPair(session) {
    // A custom view instead of login_credentials: that template only has username
    // and password, and a NUT server also needs address and port. The view
    // creates the device itself with Homey.createDevice, so we avoid the
    // list_devices template, which cannot be driven from a custom view.
    session.setHandler('probe', async (input) => {
      const konto = {
        host: String(input.host || '').trim(),
        port: Number(input.port) || DEFAULT_PORT,
        username: String(input.username || '').trim() || null,
        password: String(input.password || '') || null,
      };
      if (!konto.host) throw new Error(this.homey.__('pair.missing_host'));

      const klient = new NutClient(konto);
      try {
        await klient.connect();
        const navn = await klient.listUps();
        if (navn.length === 0) throw new Error(this.homey.__('pair.no_ups'));

        const funn = [];
        for (const n of navn) {
          await klient.login(n);
          const vars = await klient.listVars(n);
          const merke = vars['device.mfr'] || vars['ups.mfr'] || 'UPS';
          const modell = vars['device.model'] || vars['ups.model'] || n;
          const serie = vars['device.serial'] || vars['ups.serial'] || n;
          funn.push({
            name: `${merke} ${modell}`.trim(),
            data: { id: `${konto.host}:${konto.port}:${n}:${serie}` },
            settings: {
              host: konto.host,
              port: konto.port,
              username: konto.username || '',
              password: konto.password || '',
              ups_name: n,
              poll_interval: 30,
              allow_outlet_control: false,
            },
          });
        }
        return funn;
      } finally {
        await klient.disconnect().catch(() => {});
      }
    });
  }
}

module.exports = UpsDriver;
