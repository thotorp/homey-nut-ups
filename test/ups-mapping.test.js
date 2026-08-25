'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { mapVariables, parseStatus } = require('../lib/ups-mapping');

test('leser en Eaton 5P i normal drift', () => {
  const ut = mapVariables({
    'ups.status': 'OL', 'battery.charge': '100', 'battery.runtime': '2149',
    'input.voltage': '232.0', 'output.voltage': '233.3', 'ups.load': '19',
    'ups.realpower': '209', 'output.powerfactor': '0.72',
  });
  assert.strictEqual(ut.measure_battery, 100);
  assert.strictEqual(ut['measure_voltage.input'], 232);
  assert.strictEqual(ut.alarm_on_battery, false);
});

test('sekunder gjores om til minutter', () => {
  // 2149 s er riktig i NUT, men ubrukelig i et varsel klokka tre om natta.
  const ut = mapVariables({ 'battery.runtime': '2149', 'ups.status': 'OL' });
  assert.strictEqual(ut.measure_battery_runtime, 35.8);
});

test('OB utloser batterialarmen', () => {
  const ut = mapVariables({ 'ups.status': 'OB DISCHRG' });
  assert.strictEqual(ut.alarm_on_battery, true);
});

test('status er flere flagg samtidig, ikke en enkelt verdi', () => {
  const s = parseStatus('OL CHRG');
  assert.deepStrictEqual(s.flags, ['OL', 'CHRG']);
  assert.strictEqual(s.onBattery, false);
});

test('ukjente flagg forsvinner ikke - de vises som de er', () => {
  assert.match(parseStatus('OL XYZZY').text, /XYZZY/);
});

test('felter UPS-en ikke har gir ingen kapabilitet', () => {
  const ut = mapVariables({ 'ups.status': 'OL' });
  assert.ok(!('measure_temperature' in ut));
  assert.ok(!('outlet_1' in ut));
});

test('sopletall gir null og hoppes over', () => {
  const ut = mapVariables({ 'ups.status': 'OL', 'ups.load': 'n/a' });
  assert.ok(!('measure_load' in ut));
});

test('uttaksstatus blir boolsk', () => {
  const ut = mapVariables({ 'ups.status': 'OL', 'outlet.1.status': 'on', 'outlet.2.status': 'off' });
  assert.strictEqual(ut.outlet_1, true);
  assert.strictEqual(ut.outlet_2, false);
});
