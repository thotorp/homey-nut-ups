'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { mapVariables, parseStatus } = require('../lib/ups-mapping');

test('reads an Eaton 5P in normal operation', () => {
  const ut = mapVariables({
    'ups.status': 'OL', 'battery.charge': '100', 'battery.runtime': '2149',
    'input.voltage': '232.0', 'output.voltage': '233.3', 'ups.load': '19',
    'ups.realpower': '209', 'output.powerfactor': '0.72',
  });
  assert.strictEqual(ut.measure_battery, 100);
  assert.strictEqual(ut['measure_voltage.input'], 232);
  assert.strictEqual(ut.alarm_on_battery, false);
});

test('seconds are converted to minutes', () => {
  // 2149 s is correct in NUT, but useless in a notification at three in the morning.
  const ut = mapVariables({ 'battery.runtime': '2149', 'ups.status': 'OL' });
  assert.strictEqual(ut.measure_battery_runtime, 35.8);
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
