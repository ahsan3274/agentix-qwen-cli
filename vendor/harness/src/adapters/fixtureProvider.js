import fs from 'node:fs/promises';
import { resolveLifecycle } from '../domain/projection.js';

export class FixtureProvider {
  constructor(path) {
    this.path = path;
  }

  capabilities() {
    return {
      adapter: 'synthetic-fixture',
      readOnly: true,
      stats: true,
      textRecall: false,
      structuredRecall: true,
      provenance: true,
      graph: true,
      snapshots: true,
      snapshotDiff: false,
      mutations: false,
      synthetic: true,
    };
  }

  async stats() {
    const graph = await this.getGraph();
    return {
      state: 'synthetic-fixture',
      entries: graph.nodes.length,
      updates: null,
      dimension: null,
      concepts: graph.nodes.filter((node) => node.type === 'Entity').length,
      graphEdges: graph.edges.length,
    };
  }

  async getGraph() {
    return JSON.parse(await fs.readFile(this.path, 'utf8'));
  }

  async getNode(id) {
    const graph = await this.getGraph();
    return graph.nodes.find((node) => node.id === id) ?? null;
  }

  async getTimeline({ entityId, conversationId } = {}) {
    const graph = await this.getGraph();
    const assertionEvents = entityId
      ? resolveLifecycle(graph.nodes)
      .filter((node) => node.entityId === entityId)
      .map((node) => ({
        id: node.id,
        type: node.type,
        label: node.label,
        summary: node.summary,
        timestamp: node.validFrom ?? node.recordedAt ?? null,
        status: node.resolvedStatus ?? null,
      }))
      : [];
    const conversationEvents = conversationId
      ? (graph.events ?? []).filter(
          (event) => event.conversationId === conversationId,
        )
      : [];
    return [...assertionEvents, ...conversationEvents]
      .filter((event) => event.timestamp)
      .sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  }

  async getSnapshots() {
    const graph = await this.getGraph();
    return graph.snapshots ?? [];
  }

  async diffSnapshots(leftId, rightId) {
    const snapshots = await this.getSnapshots();
    const left = snapshots.find((snapshot) => snapshot.id === leftId);
    const right = snapshots.find((snapshot) => snapshot.id === rightId);
    if (!left || !right) return null;
    if (left.sourceConversationId !== right.sourceConversationId) {
      const error = new Error('Snapshots belong to different conversations.');
      error.code = 'SNAPSHOT_CONVERSATION_MISMATCH';
      throw error;
    }
    const leftEvents = new Set(left.derivedFromEventIds ?? []);
    const rightEvents = new Set(right.derivedFromEventIds ?? []);
    return {
      left,
      right,
      addedEventIds: [...rightEvents].filter((id) => !leftEvents.has(id)),
      removedEventIds: [...leftEvents].filter((id) => !rightEvents.has(id)),
      summaryChanged: left.summary !== right.summary,
    };
  }

  async getContextSources(requestId) {
    const graph = await this.getGraph();
    return (graph.requests ?? []).find((request) => request.id === requestId) ?? null;
  }
}
