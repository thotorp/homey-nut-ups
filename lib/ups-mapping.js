'use strict';

// Translates NUT variables into Homey capabilities.
//
// The NUT names are stable across manufacturers (that is the whole point of the
// project), so the same table works for Eaton, APC and the rest. Fields missing
// on a given UPS are skipped, and the capability is removed from the device
// rather than showing an empty value.

const toNumber = (v) => {
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : null;
};

const MAP = {
  'battery.charge':     { capability: 'measure_battery', parse: toNumber },
  'battery.voltage':    { capability: 'measure_battery_voltage', parse: toNumber },
  'battery.temperature':{ capability: 'measure_temperature', parse: toNumber },
  // Seconds is the correct unit in NUT, but a notification saying "1574" tells you little.
  // Minutes is the number you actually reason about during a power outage.
  'battery.runtime':    { capability: 'measure_battery_runtime', parse: (v) => {
                            const n = toNumber(v);
                            return n === null ? null : Math.round((n / 60) * 10) / 10;
                          } },
  'input.voltage':      { capability: 'measure_voltage.input', parse: toNumber },
  'output.voltage':     { capability: 'measure_voltage.output', parse: toNumber },
  'input.current':      { capability: 'measure_current.input', parse: toNumber },
  'output.current':     { capability: 'measure_current.output', parse: toNumber },
  'input.frequency':    { capability: 'measure_frequency.input', parse: toNumber },
  'output.frequency':   { capability: 'measure_frequency.output', parse: toNumber },
  'ups.load':           { capability: 'measure_load', parse: toNumber },
  'ups.realpower':      { capability: 'measure_power', parse: toNumber },
  'output.powerfactor': { capability: 'measure_power_factor', parse: toNumber },
  'ups.efficiency':     { capability: 'measure_efficiency', parse: toNumber },
  'outlet.1.status':    { capability: 'outlet_1', parse: (v) => String(v).toLowerCase() === 'on' },
  'outlet.2.status':    { capability: 'outlet_2', parse: (v) => String(v).toLowerCase() === 'on' },
};

// ups.status is a list of flags, not a single value: "OL CHRG" means
// mains power AND charging at the same time.
const STATUS_TEXT = {
  OL:    { en: 'Online',            no: 'På nettstrøm' },
  OB:    { en: 'On battery',        no: 'På batteri' },
  LB:    { en: 'Low battery',       no: 'Lavt batteri' },
  HB:    { en: 'High battery',      no: 'Høyt batteri' },
  RB:    { en: 'Replace battery',   no: 'Bytt batteri' },
  CHRG:  { en: 'Charging',          no: 'Lader' },
  DISCHRG:{ en: 'Discharging',      no: 'Utlader' },
  BYPASS:{ en: 'Bypass',            no: 'Forbikobling' },
  CAL:   { en: 'Calibrating',       no: 'Kalibrerer' },
  OFF:   { en: 'Off',               no: 'Av' },
  OVER:  { en: 'Overloaded',        no: 'Overbelastet' },
  TRIM:  { en: 'Trimming voltage',  no: 'Trimmer spenning' },
  BOOST: { en: 'Boosting voltage',  no: 'Løfter spenning' },
  FSD:   { en: 'Forced shutdown',   no: 'Tvungen nedstenging' },
};

function parseStatus(raw, lang = 'en') {
  const flags = String(raw || '').trim().split(/\s+/).filter(Boolean);
  const words = flags.map((f) => (STATUS_TEXT[f] ? STATUS_TEXT[f][lang] || STATUS_TEXT[f].en : f));
  return {
    flags,
    onBattery: flags.includes('OB'),
    lowBattery: flags.includes('LB'),
    replaceBattery: flags.includes('RB'),
    text: words.join(', ') || (lang === 'no' ? 'Ukjent' : 'Unknown'),
  };
}

/** Turns a raw NUT variable set into {capability: value}. */
function mapVariables(vars, lang = 'en') {
  const out = {};
  for (const [key, def] of Object.entries(MAP)) {
    if (!(key in vars)) continue;
    const value = def.parse(vars[key]);
    if (value !== null) out[def.capability] = value;
  }
  const status = parseStatus(vars['ups.status'], lang);
  out.ups_status = status.text;
  out.alarm_on_battery = status.onBattery;
  return out;
}

module.exports = { mapVariables, parseStatus, MAP, STATUS_TEXT };
