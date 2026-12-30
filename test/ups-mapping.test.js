'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { mapVariables, parseStatus } = require('../lib/ups-mapping');

test('reads a line-interactive UPS in normal operation', () => {
  const ut = mapVariables({
    'ups.status': 'OL', 'battery.charge': '100', 'battery.runtime': '1574',
    'input.voltage': '231.0', 'output.voltage': '231.4', 'ups.load': '34',
    'ups.realpower': '262', 'output.powerfactor': '0.80',
  });
  assert.strictEqual(ut.measure_battery, 100);
  assert.strictEqual(ut['measure_voltage.input'], 231);
  assert.strictEqual(ut.alarm_on_battery, false);
});

test('seconds are converted to minutes', () => {
  // 1574 s is correct in NUT, but useless in a notification.
  const ut = mapVariables({ 'battery.runtime': '1574', 'ups.status': 'OL' });
  assert.strictEqual(ut.measure_battery_runtime, 26.2);
});

test('OB triggers the battery alarm', () => {
  const ut = mapVariables({ 'ups.status': 'OB DISCHRG' });
  assert.strictEqual(ut.alarm_on_battery, true);
});

test('status is several flags at once, not a single value', () => {
  const s = parseStatus('OL CHRG');
  assert.deepStrictEqual(s.flags, ['OL', 'CHRG']);
  assert.strictEqual(s.onBattery, false);
});

test('unknown flags do not disappear, they are shown as they are', () => {
  assert.match(parseStatus('OL XYZZY').text, /XYZZY/);
});

test('fields the UPS does not have give no capability', () => {
  const ut = mapVariables({ 'ups.status': 'OL' });
  assert.ok(!('measure_temperature' in ut));
  assert.ok(!('outlet_1' in ut));
});

test('garbage numbers give null and are skipped', () => {
  const ut = mapVariables({ 'ups.status': 'OL', 'ups.load': 'n/a' });
  assert.ok(!('measure_load' in ut));
});

test('outlet status becomes boolean', () => {
  const ut = mapVariables({ 'ups.status': 'OL', 'outlet.1.status': 'on', 'outlet.2.status': 'off' });
  assert.strictEqual(ut.outlet_1, true);
  assert.strictEqual(ut.outlet_2, false);
});
