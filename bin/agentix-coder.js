#!/usr/bin/env node

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const qwenCli = path.join(packageRoot, 'vendor', 'qwen-code', 'cli.js');
const harnessServer = path.join(packageRoot, 'vendor', 'harness', 'src', 'server.js');
const fixturePath = path.join(packageRoot, 'vendor', 'harness', 'fixtures', 'memory-graph.json');
const manifestPath = path.join(packageRoot, 'provenance', 'build-manifest.json');
const runtimeRoot = path.join(os.homedir(), '.agentix-coder');
const shortTermRoot = path.join(runtimeRoot, 'short-term');
const explorerUrl = process.env.AGENTIX_CODER_EXPLORER_URL || 'http://127.0.0.1:4319';
const explorerAddress = new URL(explorerUrl);

function usage() {
  console.log(`Agentix Coder

Usage:
  agentix-coder [qwen arguments]
  agentix-coder chat [qwen arguments]
  agentix-coder explorer [--open]
  agentix-coder fixture [--open]
  agentix-coder recall <query>
  agentix-coder stats
  agentix-coder status
  agentix-coder doctor
  agentix-coder version
  agentix-coder help`);
}

function findOnPath(name) {
  for (const directory of (process.env.PATH ?? '').split(path.delimiter)) {
    const candidate = path.join(directory, name);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // Continue through PATH.
    }
  }
  return null;
}

function sidecarBinary() {
  return process.env.AGENTIX_BINARY || findOnPath('qwen-agentix');
}

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function qwenEnvironment() {
  fs.mkdirSync(shortTermRoot, { recursive: true, mode: 0o700 });
  const environment = {
    ...process.env,
    QWEN_AGENTIX_AUTO_TRAIN: '0',
    QWEN_MEMORY_SNAPSHOT_DIR: shortTermRoot,
    QWEN_CODE_AUTO_UPDATE: '0',
    AGENTIX_HARNESS_URL: explorerUrl,
  };
  const sidecar = sidecarBinary();
  if (sidecar) environment.QWEN_AGENTIX_BINARY = sidecar;

  // Preserve the existing Qwen Model Studio configuration without logging it.
  const settings = readJson(path.join(os.homedir(), '.qwen', 'settings.json'));
  const modelStudioKey = settings?.env?.DASHSCOPE_API_KEY;
  if (typeof modelStudioKey === 'string' && modelStudioKey.length > 0) {
    environment.DASHSCOPE_API_KEY = modelStudioKey;
    environment.OPENAI_API_KEY = modelStudioKey;
  }
  return environment;
}

async function health() {
  try {
    const response = await fetch(`${explorerUrl}/health`, {
      signal: AbortSignal.timeout(800),
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function capabilities() {
  try {
    const response = await fetch(`${explorerUrl}/v1/explorer/capabilities`, {
      signal: AbortSignal.timeout(800),
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

async function waitForHealth(attempts = 20) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (await health()) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

async function startHarness({ fixture = false, stdio = 'ignore' } = {}) {
  if (await health()) return { child: null, existing: true };
  const env = {
    ...process.env,
    AGENTIX_HARNESS_HOST: explorerAddress.hostname,
    AGENTIX_HARNESS_PORT: explorerAddress.port || '80',
  };
  if (fixture) env.AGENTIX_EXPLORER_FIXTURE = fixturePath;
  const child = spawn(process.execPath, [harnessServer], {
    env,
    stdio,
  });
  if (!(await waitForHealth())) {
    child.kill();
    throw new Error('Agentix Explorer failed to start on 127.0.0.1:4319.');
  }
  return { child, existing: false };
}

function forwardSignals(child) {
  const handlers = new Map();
  for (const signal of ['SIGINT', 'SIGTERM']) {
    const handler = () => child.kill(signal);
    handlers.set(signal, handler);
    process.on(signal, handler);
  }
  return () => {
    for (const [signal, handler] of handlers) process.off(signal, handler);
  };
}

function waitForChild(child) {
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });
}

async function runChat(args) {
  if (!fs.existsSync(qwenCli)) throw new Error('Vendored Qwen bundle is missing.');
  const harness = await startHarness();
  const qwen = spawn(process.execPath, [qwenCli, ...args], {
    env: qwenEnvironment(),
    stdio: 'inherit',
  });
  const cleanupSignals = forwardSignals(qwen);
  const result = await waitForChild(qwen);
  cleanupSignals();
  if (harness.child) harness.child.kill('SIGTERM');
  if (result.signal) process.kill(process.pid, result.signal);
  process.exitCode = result.code ?? 1;
}

async function runExplorer({ fixture = false, open = false } = {}) {
  if (await health()) {
    const currentCapabilities = await capabilities();
    if (fixture && currentCapabilities?.adapter !== 'fixture') {
      throw new Error(
        `Explorer at ${explorerUrl} is already using the ${currentCapabilities?.adapter ?? 'unknown'} adapter; choose another AGENTIX_CODER_EXPLORER_URL for fixture mode.`,
      );
    }
    console.log(`Agentix Explorer is already running at ${explorerUrl}`);
    if (open && process.platform === 'darwin') spawn('open', [explorerUrl], { detached: true, stdio: 'ignore' }).unref();
    return;
  }
  const env = {
    ...process.env,
    AGENTIX_HARNESS_HOST: explorerAddress.hostname,
    AGENTIX_HARNESS_PORT: explorerAddress.port || '80',
  };
  if (fixture) env.AGENTIX_EXPLORER_FIXTURE = fixturePath;
  const server = spawn(process.execPath, [harnessServer], { env, stdio: 'inherit' });
  const cleanupSignals = forwardSignals(server);
  if (open && process.platform === 'darwin') {
    if (await waitForHealth()) spawn('open', [explorerUrl], { detached: true, stdio: 'ignore' }).unref();
  }
  const result = await waitForChild(server);
  cleanupSignals();
  process.exitCode = result.code ?? (result.signal ? 130 : 1);
}

function runSidecar(args) {
  const binary = sidecarBinary();
  if (!binary) {
    console.error('qwen-agentix is not installed or not on PATH.');
    process.exitCode = 1;
    return;
  }
  const result = spawnSync(binary, args, { stdio: 'inherit' });
  process.exitCode = result.status ?? 1;
}

async function status() {
  console.log(`Explorer: ${(await health()) ? `running at ${explorerUrl}` : 'stopped'}`);
  console.log(`Qwen bundle: ${fs.existsSync(qwenCli) ? 'present' : 'missing'}`);
  console.log(`Agentix CLI: ${sidecarBinary() ?? 'missing'}`);
  const binary = sidecarBinary();
  if (binary) spawnSync(binary, ['stats'], { stdio: 'inherit' });
}

async function doctor() {
  const checks = [];
  const major = Number.parseInt(process.versions.node.split('.')[0], 10);
  checks.push(['Node.js >= 20', major >= 20, process.version]);
  checks.push(['Vendored Qwen bundle', fs.existsSync(qwenCli), qwenCli]);
  checks.push(['Vendored harness', fs.existsSync(harnessServer), harnessServer]);
  checks.push(['Synthetic fixture', fs.existsSync(fixturePath), fixturePath]);
  checks.push(['qwen-agentix executable', Boolean(sidecarBinary()), sidecarBinary() ?? 'not found']);
  checks.push(['Build provenance', fs.existsSync(manifestPath), manifestPath]);
  checks.push(['Short-term isolation directory', true, shortTermRoot]);
  for (const [label, passed, detail] of checks) {
    console.log(`${passed ? 'PASS' : 'FAIL'}  ${label}: ${detail}`);
  }
  console.log('INFO  Global Agentix snapshots are not used as conversation compression.');
  console.log('INFO  The memory sidecar is external and was not bundled.');
  if (checks.some(([, passed]) => !passed)) process.exitCode = 1;
}

function version() {
  const packageJson = readJson(path.join(packageRoot, 'package.json'));
  const qwenPackage = readJson(path.join(packageRoot, 'vendor', 'qwen-code', 'package.json'));
  const manifest = readJson(manifestPath);
  console.log(`agentix-coder ${packageJson?.version ?? 'unknown'}`);
  console.log(`qwen-code ${qwenPackage?.version ?? 'unknown'}`);
  console.log(`qwen source ${manifest?.qwen?.commit ?? 'unknown'}${manifest?.qwen?.dirty ? ' + local modifications' : ''}`);
}

const args = process.argv.slice(2);
const command = args[0];

try {
  if (!command || command === 'chat') {
    await runChat(command === 'chat' ? args.slice(1) : args);
  } else if (command === 'explorer') {
    await runExplorer({ open: args.includes('--open') });
  } else if (command === 'fixture') {
    await runExplorer({ fixture: true, open: args.includes('--open') });
  } else if (command === 'recall') {
    if (args.length < 2) throw new Error('recall requires a query.');
    runSidecar(['recall', args.slice(1).join(' ')]);
  } else if (command === 'stats') {
    runSidecar(['stats']);
  } else if (command === 'status') {
    await status();
  } else if (command === 'doctor') {
    await doctor();
  } else if (command === 'version' || command === '--version' || command === '-v') {
    version();
  } else if (command === 'help' || command === '--help' || command === '-h') {
    usage();
  } else {
    await runChat(args);
  }
} catch (error) {
  console.error(`agentix-coder: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
