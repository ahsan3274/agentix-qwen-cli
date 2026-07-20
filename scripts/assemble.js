import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const qwenRoot = process.env.QWEN_CODE_SOURCE || path.resolve(root, '..', 'qwen-code');
const siblingAgentix = path.resolve(root, '..', 'agentix');
const legacyHarness = path.resolve(root, '..', 'agentix-harness');
const harnessRoot = process.env.AGENTIX_HARNESS_SOURCE
  || (fs.existsSync(siblingAgentix) ? siblingAgentix : legacyHarness);
const vendorRoot = path.join(root, 'vendor');
const provenanceRoot = path.join(root, 'provenance');

function requirePath(target, label) {
  if (!fs.existsSync(target)) throw new Error(`${label} not found: ${target}`);
}

function copy(source, destination) {
  fs.cpSync(source, destination, { recursive: true, force: true });
}

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function git(args) {
  return execFileSync('git', args, { cwd: qwenRoot, encoding: 'utf8' }).trimEnd();
}

requirePath(path.join(qwenRoot, 'dist', 'cli.js'), 'Built Qwen bundle');
requirePath(path.join(harnessRoot, 'src', 'server.js'), 'Agentix harness');
requirePath(
  path.join(harnessRoot, 'node_modules', 'cytoscape', 'dist', 'cytoscape.esm.min.mjs'),
  'Local Cytoscape bundle',
);

fs.rmSync(vendorRoot, { recursive: true, force: true });
fs.rmSync(provenanceRoot, { recursive: true, force: true });
fs.mkdirSync(vendorRoot, { recursive: true });
fs.mkdirSync(provenanceRoot, { recursive: true });

copy(path.join(qwenRoot, 'dist'), path.join(vendorRoot, 'qwen-code'));
copy(path.join(qwenRoot, 'package.json'), path.join(vendorRoot, 'qwen-code', 'package.json'));
for (const licenseName of ['LICENSE', 'LICENSE.txt', 'NOTICE']) {
  const licensePath = path.join(qwenRoot, licenseName);
  if (fs.existsSync(licensePath)) {
    copy(licensePath, path.join(vendorRoot, 'qwen-code', licenseName));
  }
}
for (const directory of ['src', 'public', 'fixtures', 'docs']) {
  copy(path.join(harnessRoot, directory), path.join(vendorRoot, 'harness', directory));
}
copy(path.join(harnessRoot, 'package.json'), path.join(vendorRoot, 'harness', 'package.json'));

const cytoscapeTarget = path.join(
  vendorRoot,
  'harness',
  'node_modules',
  'cytoscape',
  'dist',
  'cytoscape.esm.min.mjs',
);
fs.mkdirSync(path.dirname(cytoscapeTarget), { recursive: true });
copy(
  path.join(harnessRoot, 'node_modules', 'cytoscape', 'dist', 'cytoscape.esm.min.mjs'),
  cytoscapeTarget,
);
copy(
  path.join(harnessRoot, 'node_modules', 'cytoscape', 'LICENSE'),
  path.join(vendorRoot, 'harness', 'CYTOSCAPE-LICENSE'),
);

const status = git(['status', '--short']);
fs.writeFileSync(path.join(provenanceRoot, 'qwen-status.txt'), `${status}\n`);
fs.writeFileSync(
  path.join(provenanceRoot, 'qwen-local.patch'),
  execFileSync('git', ['diff', '--binary'], { cwd: qwenRoot, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }),
);

const overlayRoot = path.join(provenanceRoot, 'qwen-working-tree-overlay');
for (const line of status.split('\n').filter(Boolean)) {
  const relative = line.slice(3).replace(/^.* -> /, '');
  if (relative === '.memory-patch-backup/' || relative.startsWith('.memory-patch-backup/')) {
    continue;
  }
  const source = path.join(qwenRoot, relative);
  if (fs.existsSync(source)) copy(source, path.join(overlayRoot, relative));
}

const qwenPackage = JSON.parse(fs.readFileSync(path.join(qwenRoot, 'package.json'), 'utf8'));
const harnessPackage = JSON.parse(fs.readFileSync(path.join(harnessRoot, 'package.json'), 'utf8'));
const manifest = {
  builtAt: new Date().toISOString(),
  package: 'agentix-qwen-cli',
  qwen: {
    version: qwenPackage.version,
    commit: git(['rev-parse', 'HEAD']),
    dirty: status.length > 0,
    bundleSha256: sha256(path.join(vendorRoot, 'qwen-code', 'cli.js')),
  },
  harness: {
    version: harnessPackage.version,
    serverSha256: sha256(path.join(vendorRoot, 'harness', 'src', 'server.js')),
  },
  boundaries: {
    sidecarBundled: false,
    runtimeMemoryBundled: false,
    credentialsBundled: false,
    sidecarInterface: 'qwen-agentix CLI only',
  },
};
fs.writeFileSync(
  path.join(provenanceRoot, 'build-manifest.json'),
  `${JSON.stringify(manifest, null, 2)}\n`,
);

fs.chmodSync(path.join(root, 'bin', 'agentix-coder.js'), 0o755);
console.log(`Assembled Agentix Coder with Qwen ${qwenPackage.version}.`);
console.log(`Qwen bundle SHA-256: ${manifest.qwen.bundleSha256}`);
