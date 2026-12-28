#!/usr/bin/env node
/**
 * Local PostgreSQL lifecycle helper for development & testing.
 *
 * Uses the PostgreSQL 17 binaries shipped with the `embedded-postgres`
 * package, so no Docker or system-wide PostgreSQL install is required.
 * In production, point DATABASE_URL at a managed PostgreSQL server instead.
 *
 *   node scripts/db.mjs start|stop|status|reset
 *
 * Notes
 *  - PostgreSQL on Windows cannot run initdb from a directory whose path
 *    contains non-ASCII characters. When the project path has such characters,
 *    the binaries are copied once to an ASCII-only folder in the OS temp dir.
 *  - The data directory also lives in the OS temp dir (override with PG_DATA_DIR).
 */
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { connect } from 'node:net';
import os from 'node:os';

const require = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const PORT = Number(process.env.PG_PORT || 54329);
const USER = process.env.PG_USER || 'postgres';
const PASSWORD = process.env.PG_PASSWORD || 'postgres';
const DATA_DIR = process.env.PG_DATA_DIR || join(os.tmpdir(), 'velocity-crm-pgdata');
const LOG_FILE = join(DATA_DIR, 'server.log');
const DATABASES = ['velocity_crm', 'velocity_crm_test'];

function nativeDir() {
  const osName = process.platform === 'win32' ? 'windows' : process.platform;
  const archName = process.arch === 'arm64' ? 'arm64' : process.arch === 'ia32' ? 'ia32' : 'x64';
  const pkg = `@embedded-postgres/${osName}-${archName}`;
  let pkgDir;
  try {
    pkgDir = dirname(require.resolve(`${pkg}/package.json`));
  } catch {
    pkgDir = join(root, 'node_modules', pkg);
  }
  const native = join(pkgDir, 'native');
  if (!existsSync(native)) {
    throw new Error(`PostgreSQL binaries not found (${pkg}). Run "npm install" first.`);
  }
  return { native, pkgDir };
}

function binDir() {
  const { native, pkgDir } = nativeDir();
  const needsCopy = /[^\x00-\x7F]/.test(native) && process.platform === 'win32';
  if (!needsCopy) return join(native, 'bin');

  // Copy binaries to an ASCII-only location (cached, keyed by package version).
  const version = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')).version;
  const target = join(os.tmpdir(), 'velocity-crm-pgbin');
  const marker = join(target, '.version');
  if (!existsSync(marker) || readFileSync(marker, 'utf8') !== version) {
    console.log('Preparing PostgreSQL binaries in an ASCII-only path (one-time copy)…');
    rmSync(target, { recursive: true, force: true });
    mkdirSync(target, { recursive: true });
    cpSync(native, target, { recursive: true });
    writeFileSync(marker, version);
  }
  return join(target, 'bin');
}

const bin = (name) => join(binDir(), process.platform === 'win32' ? `${name}.exe` : name);

function runSync(exe, args, opts = {}) {
  return spawnSync(exe, args, { encoding: 'utf8', ...opts });
}

function isInitialised() {
  return existsSync(join(DATA_DIR, 'PG_VERSION'));
}

function isRunning() {
  if (!isInitialised()) return false;
  return runSync(bin('pg_ctl'), ['-D', DATA_DIR, 'status']).status === 0;
}

function waitForPort(port, timeoutMs = 30000) {
  return new Promise((resolvePromise, reject) => {
    const start = Date.now();
    const attempt = () => {
      const socket = connect({ host: '127.0.0.1', port });
      socket.setTimeout(1000);
      socket.once('connect', () => {
        socket.destroy();
        resolvePromise(true);
      });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() - start > timeoutMs) reject(new Error(`PostgreSQL did not start listening on port ${port}`));
        else setTimeout(attempt, 300);
      });
      socket.once('timeout', () => {
        socket.destroy();
        if (Date.now() - start > timeoutMs) reject(new Error(`PostgreSQL did not start listening on port ${port}`));
        else setTimeout(attempt, 300);
      });
    };
    attempt();
  });
}

async function ensureDatabases() {
  const { Client } = require('pg');
  // After an unclean shutdown the port can accept TCP connections while the
  // server is still replaying its WAL, so retry until it accepts queries.
  const deadline = Date.now() + 60000;
  for (const db of DATABASES) {
    for (;;) {
      const client = new Client({ host: '127.0.0.1', port: PORT, user: USER, password: PASSWORD, database: 'postgres', connectionTimeoutMillis: 3000 });
      try {
        await client.connect();
      } catch (err) {
        await client.end().catch(() => {});
        if (Date.now() > deadline) throw err;
        await new Promise((r) => setTimeout(r, 1000));
        continue;
      }
      try {
        const r = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [db]);
        if (r.rowCount === 0) {
          await client.query(`CREATE DATABASE "${db}"`);
          console.log(`Created database "${db}"`);
        }
      } finally {
        await client.end();
      }
      break;
    }
  }
}

async function start() {
  if (isRunning()) {
    console.log(`PostgreSQL is already running on port ${PORT}.`);
    await ensureDatabases();
    return;
  }
  const pgBin = binDir();
  if (!isInitialised()) {
    console.log('Initialising PostgreSQL cluster…');
    rmSync(DATA_DIR, { recursive: true, force: true });
    const pwFile = join(os.tmpdir(), `vc-pwauth-${process.pid}-${Date.now()}`);
    writeFileSync(pwFile, PASSWORD);
    const init = runSync(join(pgBin, process.platform === 'win32' ? 'initdb.exe' : 'initdb'), [
      '-D', DATA_DIR,
      '-U', USER,
      '--auth=scram-sha-256',
      `--pwfile=${pwFile}`,
      '-E', 'UTF8',
      '--locale=C',
      '--no-instructions',
    ]);
    rmSync(pwFile, { force: true });
    if (init.status !== 0) {
      console.error(init.stdout, init.stderr);
      throw new Error('initdb failed');
    }
  }

  const child = spawn(
    join(pgBin, process.platform === 'win32' ? 'pg_ctl.exe' : 'pg_ctl'),
    ['-D', DATA_DIR, '-l', LOG_FILE, '-o', `-p ${PORT} -c listen_addresses=127.0.0.1`, '-w', 'start'],
    { stdio: 'ignore', detached: true, windowsHide: true },
  );
  child.unref();
  try {
    await waitForPort(PORT, 45000);
  } catch (e) {
    if (existsSync(LOG_FILE)) console.error(readFileSync(LOG_FILE, 'utf8').slice(-3000));
    throw e;
  }
  console.log(`PostgreSQL started on 127.0.0.1:${PORT}`);
  await ensureDatabases();
}

function stop() {
  if (!isRunning()) {
    console.log('PostgreSQL is not running.');
    return;
  }
  const res = runSync(bin('pg_ctl'), ['-D', DATA_DIR, '-m', 'fast', 'stop']);
  if (res.status !== 0) {
    console.error(res.stdout, res.stderr);
    process.exitCode = 1;
  } else {
    console.log('PostgreSQL stopped.');
  }
}

const cmd = process.argv[2] || 'start';
if (cmd === 'start') {
  start().catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  });
} else if (cmd === 'stop') {
  stop();
} else if (cmd === 'status') {
  const up = isRunning();
  console.log(up ? `running on port ${PORT}` : 'stopped');
  process.exit(up ? 0 : 1);
} else if (cmd === 'reset') {
  if (isRunning()) stop();
  rmSync(DATA_DIR, { recursive: true, force: true });
  console.log('Data directory removed. Run "npm run db:start" to re-initialise.');
} else {
  console.log('Usage: node scripts/db.mjs start|stop|status|reset');
  process.exit(1);
}
