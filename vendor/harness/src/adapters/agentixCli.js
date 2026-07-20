import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export function parseStats(output) {
  const getNumber = (label) => {
    const match = output.match(new RegExp(`${label}:\\s*(\\d+)`, 'i'));
    return match ? Number.parseInt(match[1], 10) : null;
  };
  const stateMatch = output.match(/State:\s*([^\n]+)/i);
  return {
    state: stateMatch?.[1]?.trim() ?? null,
    entries: getNumber('Entries'),
    updates: getNumber('Updates'),
    dimension: getNumber('Dimension'),
    concepts: getNumber('Concepts'),
    graphEdges: getNumber('Graph edges'),
  };
}

export class AgentixCliAdapter {
  constructor({ binary = process.env.AGENTIX_BINARY || 'qwen-agentix' } = {}) {
    this.binary = binary;
  }

  capabilities() {
    return {
      adapter: 'documented-cli',
      readOnly: true,
      stats: true,
      textRecall: true,
      structuredRecall: false,
      provenance: false,
      graph: false,
      snapshots: false,
      snapshotDiff: false,
      mutations: false,
    };
  }

  async stats() {
    const { stdout } = await execFileAsync(this.binary, ['stats'], {
      timeout: 15_000,
      maxBuffer: 1024 * 1024,
    });
    return parseStats(stdout);
  }

  async getGraph() {
    const error = new Error(
      'The documented Agentix CLI does not expose attributable graph records.',
    );
    error.code = 'STRUCTURED_GRAPH_UNAVAILABLE';
    throw error;
  }

  async getNode() {
    return this.getGraph();
  }

  async getTimeline() {
    return this.getGraph();
  }

  async getSnapshots() {
    return this.getGraph();
  }

  async diffSnapshots() {
    return this.getGraph();
  }

  async getContextSources() {
    return this.getGraph();
  }
}
