'use strict';

const net = require('net');

// Default port for upsd. Synology exposes it when "Enable network UPS server"
// is on, and the client has to be on the permitted list in DSM.
const DEFAULT_PORT = 3493;

class NutError extends Error {
  constructor(message, code = null) {
    super(message);
    this.name = 'NutError';
    this.code = code;
  }
}

/**
 * Client for the Network UPS Tools text protocol.
 *
 * Written from scratch instead of using node-nut: the known package sets a
 * busy flag for each command and only clears it on the successful reply path.
 * When upsd replies ERR (for example on an empty USERNAME) the flag stays set,
 * and every later command fails with "Other communication still running" until
 * the process is restarted. Here the commands are serialised in a queue where
 * both OK and ERR release the next in line.
 */
class NutClient {
  constructor({ host, port = DEFAULT_PORT, username = null, password = null, timeout = 10000 }) {
    if (!host) throw new NutError('host is missing');
    this.host = host;
    this.port = Number(port) || DEFAULT_PORT;
    this.username = username || null;
    this.password = password || null;
    this.timeout = timeout;

    this.socket = null;
    this.buffer = '';
    this.queue = [];      // pending commands
    this.current = null;  // the command waiting for a reply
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
        this._failAll(new NutError(`Connection failed: ${err.message}`));
        reject(new NutError(`Connection failed: ${err.message}`));
      };

      socket.once('error', onError);
      socket.once('timeout', () => onError(new Error('timeout')));

      socket.once('connect', () => {
        socket.removeListener('error', onError);
        socket.on('error', (err) => this._teardown(err));
        socket.on('close', () => this._teardown(new NutError('The connection was closed')));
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
    // LOGOUT is polite, but we do not wait for the reply: the socket is closed anyway.
    try { this.socket.write('LOGOUT\n'); } catch (e) { /* ignored */ }
    const socket = this.socket;
    this.socket = null;
    this._failAll(new NutError('Disconnected'));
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
    if (!job) return; // unexpected line with no pending command

    if (line.startsWith('ERR ')) {
      const code = line.slice(4).trim();
      this._finish(job, new NutError(`upsd replied ERR ${code}`, code));
      return;
    }

    if (job.multiline) {
      if (line.startsWith('BEGIN LIST')) return;      // opens the list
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
      this._finish(job, new NutError(`Timeout on "${job.command}"`));
    }, this.timeout);
    try {
      this.socket.write(`${job.command}\n`);
    } catch (err) {
      this._finish(job, new NutError(`Could not send: ${err.message}`));
    }
  }

  /** Sends a command and waits for the reply. The queue ensures one at a time. */
  send(command, { multiline = false } = {}) {
    if (!this.connected) return Promise.reject(new NutError('Not connected'));
    return new Promise((resolve, reject) => {
      this.queue.push({ command, multiline, lines: [], resolve, reject, timer: null });
      this._pump();
    });
  }

  /**
   * Logs in if a username is set. Synology requires it: empty values give
   * ERR INVALID-ARGUMENT, and the default account is monuser/secret.
   */
  async login(upsName) {
    if (!this.username) return;
    await this.send(`USERNAME ${this.username}`);
    if (this.password) await this.send(`PASSWORD ${this.password}`);
    if (upsName) await this.send(`LOGIN ${upsName}`);
  }

  /** The names of the UPSes the server knows about. Synology calls its own "ups". */
  async listUps() {
    const lines = await this.send('LIST UPS', { multiline: true });
    return lines
      .map((l) => /^UPS\s+(\S+)/.exec(l))
      .filter(Boolean)
      .map((m) => m[1]);
  }

  /** All variables for a UPS as a flat object. */
  async listVars(upsName) {
    const lines = await this.send(`LIST VAR ${upsName}`, { multiline: true });
    const out = {};
    for (const line of lines) {
      // Format: VAR <ups> <key> "<value>"
      const m = /^VAR\s+\S+\s+(\S+)\s+"([\s\S]*)"$/.exec(line);
      if (m) out[m[1]] = m[2];
    }
    return out;
  }

  /** The commands the driver offers. Says nothing about what the user is allowed to do. */
  async listCommands(upsName) {
    const lines = await this.send(`LIST CMD ${upsName}`, { multiline: true });
    return lines
      .map((l) => /^CMD\s+\S+\s+(\S+)/.exec(l))
      .filter(Boolean)
      .map((m) => m[1]);
  }

  /**
   * Runs an instant command. Throws with code ACCESS-DENIED if the account only
   * has read access, which is the norm for Synology's monuser.
   */
  async runCommand(upsName, command) {
    const reply = await this.send(`INSTCMD ${upsName} ${command}`);
    if (!/^OK/.test(reply)) throw new NutError(`Unexpected reply: ${reply}`);
    return true;
  }
}

module.exports = { NutClient, NutError, DEFAULT_PORT };
