'use strict';

const Homey = require('homey');

class NutUpsApp extends Homey.App {
  async onInit() {
    // Kortene hentes en gang og deles: getDeviceTriggerCard er billig, men
    // enhetene skal ikke matte kjenne til navnene sine spredt utover.
    this.trigger = {
      onBattery: this.homey.flow.getDeviceTriggerCard('on_battery'),
      onLine: this.homey.flow.getDeviceTriggerCard('on_line'),
      statusChanged: this.homey.flow.getDeviceTriggerCard('status_changed'),
      replaceBattery: this.homey.flow.getDeviceTriggerCard('replace_battery'),
    };

    this.homey.flow.getConditionCard('is_on_battery')
      .registerRunListener(async (args) => args.device.getCapabilityValue('alarm_on_battery') === true);

    this.homey.flow.getActionCard('set_outlet')
      .registerRunListener(async (args) => args.device.settOttak(Number(args.outlet), args.state === 'on'));

    this.log('UPS (NUT) startet');
  }
}

module.exports = NutUpsApp;
