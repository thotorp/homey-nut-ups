'use strict';

const net = require('net');

// Standardport for upsd. Synology eksponerer den nar "Enable network UPS
// server" er pa, og klienten ma sta i tillatelseslisten i DSM.
const DEFAULT_PORT = 3493;

class NutError extends Error {
  constructor(message, code = null) {
    super(message);
    this.name = 'NutError';
    this.code = code;
  }
}

/**
 * Klient for Network UPS Tools sin tekstprotokoll.
 *
 * Skrevet fra bunnen framfor a bruke node-ken: den kjente pakka setter et
 * busy-flagg for hver kommando og nullstiller det bare pa den vellykkede
 * svarveien. Nar upsd svarer ERR - for eksempel pa en tom USERNAME - blir
 * flagget staende, og enhver senere kommando feiler med "Other communication
 * still running" til prosessen restartes. Her serialiseres kommandoene i en
 * ko der bade OK og ERR losner neste i rekka.
 */
class NutClient {
  constructor({ host, port = DEFAULT_PORT, username = null, password = null, timeout = 10000 }) {
    if (!host) throw new NutError('host mangler');
    this.host = host;
    this.port = Number(port) || DEFAULT_PORT;
    this.username = username || null;
    this.password = password || null;
    this.timeout = timeout;

    this.socket = null;
    this.buffer = '';
    this.queue = [];      // ventende kommandoer
    this.current = null;  // kommandoen som venter pa svar
  }

  get connected() {
    return !!(this.socket && !this.socket.destroyed);
  }

  connect() {
    if (this.connected) return Promise.resolve();

    return new Promise((resolve, reject) => {
      const socket = net.createConnection({ host: this.host, port: this.port });
      socket.setEncoding('utf8');
      socket.setTimeout(this.timeout);

      const onError = (err) => {
        socket.destroy();
        this._failAll(new NutError(`Tilkobling mislyktes: ${err.message}`));
        reject(new NutError(`Tilkobling mislyktes: ${err.message}`));
      };

      socket.once('error', onError);
      socket.once('timeout', () => onError(new Error('tidsavbrudd')));

      socket.once('connect', () => {
        socket.removeListener('error', onError);
        socket.on('error', (err) => this._teardown(err));
        socket.on('close', () => this._teardown(new NutError('Forbindelsen ble lukket')));
        socket.on('data', (chunk) => this._onData(chunk));
        this.socket = socket;
        this.buffer = '';
        resolve();
      });
    });
  }

  _teardown(err) {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.destroy();
      this.socket = null;
    }
    this._failAll(err instanceof NutError ? err : new NutError(String(err && err.message || err)));
  }

  _failAll(err) {
    const pending = this.current ? [this.current, ...this.queue] : [...this.queue];
    this.current = null;
    this.queue = [];
    for (const job of pending) job.reject(err);
  }

  disconnect() {
    if (!this.connected) return Promise.resolve();
    // LOGOUT er hoflig, men vi venter ikke pa svaret: sokkelen lukkes uansett.
    try { this.socket.write('LOGOUT\n'); } catch (e) { /* ignoreres */ }
    const socket = this.socket;
    this.socket = null;
    this._failAll(new NutError('Frakoblet'));
    return new Promise((resolve) => {
      socket.removeAllListeners();
      socket.end(() => { socket.destroy(); resolve(); });
    });
  }

  _onData(chunk) {
    this.buffer += chunk;
    let index;
    while ((index = this.buffer.indexOf('\n')) !== -1) {
      const line = this.buffer.slice(0, index).replace(/\r$/, '');
      this.buffer = this.buffer.slice(index + 1);
      this._onLine(line);
    }
  }

  _onLine(line) {
    const job = this.current;
    if (!job) return; // uventet linje uten ventende kommando

    if (line.startsWith('ERR ')) {
      const code = line.slice(4).trim();
      this._finish(job, new NutError(`upsd svarte ERR ${code}`, code));
      return;
    }

    if (job.multiline) {
      if (line.startsWith('BEGIN LIST')) return;      // apner lista
      if (line.startsWith('END LIST')) {
        this._finish(job, null, job.lines);
        return;
      }
      job.lines.push(line);
      return;
    }

    this._finish(job, null, line);
  }

  _finish(job, err, value) {
    if (job.timer) clearTimeout(job.timer);
    this.current = null;
    if (err) job.reject(err); else job.resolve(value);
    this._pump();
  }

  _pump() {
    if (this.current || this.queue.length === 0) return;
    const job = this.queue.shift();
    this.current = job;
    job.timer = setTimeout(() => {
      this._finish(job, new NutError(`Tidsavbrudd pa "${job.command}"`));
    }, this.timeout);
    try {
      this.socket.write(`${job.command}\n`);
    } catch (err) {
      this._finish(job, new NutError(`Kunne ikke sende: ${err.message}`));
    }
  }

  /** Sender en kommando og venter pa svar. Koen sikrer en om gangen. */
  send(command, { multiline = false } = {}) {
    if (!this.connected) return Promise.reject(new NutError('Ikke tilkoblet'));
    return new Promise((resolve, reject) => {
      this.queue.push({ command, multiline, lines: [], resolve, reject, timer: null });
      this._pump();
    });
  }

  /**
   * Logger inn hvis brukernavn er satt. Synology krever det: tomme verdier gir
   * ERR INVALID-ARGUMENT, og standardkontoen er monuser/secret.
   */
  async login(upsName) {
    if (!this.username) return;
    await this.send(`USERNAME ${this.username}`);
    if (this.password) await this.send(`PASSWORD ${this.password}`);
    if (upsName) await this.send(`LOGIN ${upsName}`);
  }

  /** Navnene pa UPS-ene serveren kjenner. Synology kaller sin "ups". */
  async listUps() {
    const lines = await this.send('LIST UPS', { multiline: true });
    return lines
      .map((l) => /^UPS\s+(\S+)/.exec(l))
      .filter(Boolean)
      .map((m) => m[1]);
  }

  /** Alle variabler for en UPS som et flatt objekt. */
  async listVars(upsName) {
    const lines = await this.send(`LIST VAR ${upsName}`, { multiline: true });
    const out = {};
    for (const line of lines) {
      // Format: VAR <ups> <nokkel> "<verdi>"
      const m = /^VAR\s+\S+\s+(\S+)\s+"([\s\S]*)"$/.exec(line);
      if (m) out[m[1]] = m[2];
    }
    return out;
  }

  /** Kommandoene driveren tilbyr. Sier ingenting om hva brukeren har lov til. */
  async listCommands(upsName) {
    const lines = await this.send(`LIST CMD ${upsName}`, { multiline: true });
    return lines
      .map((l) => /^CMD\s+\S+\s+(\S+)/.exec(l))
      .filter(Boolean)
      .map((m) => m[1]);
  }

  /**
   * Kjorer en oyeblikkelig kommando. Kaster med code ACCESS-DENIED hvis
   * kontoen bare har leserettigheter, som er normalen for Synology sin monuser.
   */
  async runCommand(upsName, command) {
    const reply = await this.send(`INSTCMD ${upsName} ${command}`);
    if (!/^OK/.test(reply)) throw new NutError(`Uventet svar: ${reply}`);
    return true;
  }
}

module.exports = { NutClient, NutError, DEFAULT_PORT };
