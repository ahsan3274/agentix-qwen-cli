import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(root, 'bin', 'agentix-coder.js');

test('assembled package contains coder, harness, fixture, and provenance', () => {
  for (const relative of [
    'vendor/qwen-code/cli.js',
    'vendor/qwen-code/LICENSE',
    'vendor/harness/src/server.js',
    'vendor/harness/public/index.html',
    'vendor/harness/fixtures/memory-graph.json',
    'vendor/harness/CYTOSCAPE-LICENSE',
    'provenance/build-manifest.json',
    'provenance/qwen-local.patch',
  ]) {
    assert.equal(fs.existsSync(path.join(root, relative)), true, relative);
  }
});

test('build manifest excludes sidecar, memory, and credentials', () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, 'provenance', 'build-manifest.json'), 'utf8'),
  );
  assert.equal(manifest.boundaries.sidecarBundled, false);
  assert.equal(manifest.boundaries.runtimeMemoryBundled, false);
  assert.equal(manifest.boundaries.credentialsBundled, false);
});

test('unified launcher reports vendored versions', () => {
  const result = spawnSync(process.execPath, [cli, 'version'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /agentix-coder 0\.1\.0/);
  assert.match(result.stdout, /qwen-code 0\.14\.5/);
});

test('doctor verifies package boundaries', () => {
  const result = spawnSync(process.execPath, [cli, 'doctor'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /PASS  Vendored Qwen bundle/);
  assert.match(result.stdout, /Global Agentix snapshots are not used/);
});
