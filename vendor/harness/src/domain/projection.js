const REMOTE_ALLOWED = new Set(['public', 'remote_allowed']);
const SENSITIVITY_RANK = new Map([
  ['public', 0],
  ['remote_allowed', 1],
  ['local_only', 2],
  ['restricted', 3],
  ['secret_reference', 4],
  ['secret', 5],
]);

function tokenize(value) {
  return new Set(
    String(value ?? '')
      .toLowerCase()
      .match(/[a-z0-9:_-]+/g) ?? [],
  );
}

function lexicalMatch(query, record) {
  const queryTokens = tokenize(query);
  if (!queryTokens.size) return 0;
  const recordTokens = tokenize(
    `${record.label ?? ''} ${record.summary ?? ''} ${record.entityId ?? ''}`,
  );
  let matches = 0;
  for (const token of queryTokens) {
    if (recordTokens.has(token)) matches += 1;
  }
  return matches / queryTokens.size;
}

export function validateConversationSnapshot(snapshot, conversationId) {
  if (snapshot == null) return;
  if (snapshot.sourceConversationId !== conversationId) {
    const error = new Error(
      'Short-term snapshot source does not match the active conversation.',
    );
    error.code = 'SNAPSHOT_CONVERSATION_MISMATCH';
    throw error;
  }
}

export function resolveLifecycle(records) {
  const superseded = new Set();
  for (const record of records) {
    for (const id of record.supersedes ?? []) superseded.add(id);
  }
  return records.map((record) => ({
    ...record,
    resolvedStatus: superseded.has(record.id) ? 'superseded' : 'current',
  }));
}

export function validateGraph(records) {
  const ids = new Set();
  const byId = new Map();
  for (const record of records) {
    if (!record.id || ids.has(record.id)) {
      const error = new Error(`Graph record ID is missing or duplicated: ${record.id ?? 'undefined'}`);
      error.code = 'INVALID_GRAPH_ID';
      throw error;
    }
    ids.add(record.id);
    byId.set(record.id, record);
    if (record.lifecycle === 'archived' && record.operationallyEligible !== false) {
      const error = new Error(`Archived entity is operationally eligible: ${record.id}`);
      error.code = 'INVALID_LIFECYCLE_STATE';
      throw error;
    }
  }

  const visiting = new Set();
  const visited = new Set();
  function visit(id) {
    if (visiting.has(id)) {
      const error = new Error(`Supersession cycle detected at ${id}`);
      error.code = 'SUPERSESSION_CYCLE';
      throw error;
    }
    if (visited.has(id) || !byId.has(id)) return;
    visiting.add(id);
    for (const target of byId.get(id).supersedes ?? []) {
      if (target === id) {
        const error = new Error(`Record supersedes itself: ${id}`);
        error.code = 'SUPERSESSION_CYCLE';
        throw error;
      }
      visit(target);
    }
    visiting.delete(id);
    visited.add(id);
  }
  for (const id of ids) visit(id);
}

export function effectiveSensitivity(record) {
  return [record.sensitivity, ...(record.inputSensitivities ?? [])]
    .filter(Boolean)
    .reduce((mostRestrictive, current) =>
      (SENSITIVITY_RANK.get(current) ?? 5) >
      (SENSITIVITY_RANK.get(mostRestrictive) ?? 5)
        ? current
        : mostRestrictive,
    record.sensitivity ?? 'restricted');
}

export function isVisible(record, providerClass, capabilities = []) {
  const sensitivity = effectiveSensitivity(record);
  if (providerClass === 'remote') {
    return REMOTE_ALLOWED.has(sensitivity);
  }
  if (sensitivity === 'restricted') {
    return capabilities.includes('memory:restricted:read');
  }
  return sensitivity !== 'secret';
}

export function projectGraph(
  graph,
  {
    query = '',
    scopes = [],
    providerClass = 'local',
    capabilities = [],
    includeHistorical = false,
    limit = 250,
  } = {},
) {
  const safeLimit = Math.max(1, Math.min(Number(limit) || 250, 500));
  validateGraph(graph.nodes ?? []);
  const resolved = resolveLifecycle(graph.nodes ?? []);
  const eligible = resolved.filter((record) => {
    if (!isVisible(record, providerClass, capabilities)) return false;
    if (!includeHistorical && record.resolvedStatus === 'superseded') return false;
    if (scopes.length && !scopes.includes(record.scope)) return false;
    return true;
  });

  const hasQuery = String(query).trim().length > 0;
  const ranked = eligible
    .map((record) => {
      const semanticMatch = Number.isFinite(record.semanticScore)
        ? record.semanticScore
        : lexicalMatch(query, record);
      const scopeMatch = scopes.includes(record.scope) ? 0.2 : 0;
      const importance = Math.max(0, Math.min(record.importance ?? 0, 1)) * 0.1;
      const confidence = Math.max(0, Math.min(record.confidence ?? 0, 1)) * 0.1;
      const historicalPenalty = record.resolvedStatus === 'superseded' ? 1 : 0;
      return {
        record,
        matchesQuery: !hasQuery || semanticMatch > 0,
        score: semanticMatch + scopeMatch + importance + confidence - historicalPenalty,
        reasons: [
          semanticMatch > 0 ? 'semantic_match' : null,
          scopeMatch > 0 ? 'scope_match' : null,
          record.resolvedStatus === 'current' ? 'current_state' : 'historical',
        ].filter(Boolean),
      };
    })
    .filter(({ matchesQuery }) => matchesQuery)
    .sort((a, b) => b.score - a.score || a.record.id.localeCompare(b.record.id));

  const selected = ranked.slice(0, safeLimit);
  const selectedIds = new Set(selected.map(({ record }) => record.id));
  const edges = (graph.edges ?? []).filter(
    (edge) => selectedIds.has(edge.source) && selectedIds.has(edge.target),
  );

  return {
    nodes: selected.map(({ record }) => ({
      ...record,
      effectiveSensitivity: effectiveSensitivity(record),
    })),
    edges,
    ranking: selected.map(({ record, score, reasons }) => ({
      nodeId: record.id,
      score,
      reasons,
    })),
    truncated: ranked.length > safeLimit,
    totalEligible: ranked.length,
  };
}
