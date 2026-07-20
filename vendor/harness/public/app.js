import cytoscape from '/vendor/cytoscape.esm.min.mjs';

const $ = (selector) => document.querySelector(selector);
const themeSelect = $('#theme-select');
const notice = $('#notice');
const adapterBadge = $('#adapter-badge');
const media = matchMedia('(prefers-color-scheme: dark)');
let graph;
let selectedNode;

function resolvedTheme(mode) {
  return mode === 'system' ? (media.matches ? 'dark' : 'light') : mode;
}

function applyTheme(mode) {
  document.documentElement.dataset.themeMode = mode;
  document.documentElement.dataset.theme = resolvedTheme(mode);
  localStorage.setItem('agentix-theme', mode);
  themeSelect.value = mode;
  if (graph) graph.style(graphStyle());
}

themeSelect.addEventListener('change', () => applyTheme(themeSelect.value));
media.addEventListener('change', () => {
  if (themeSelect.value === 'system') applyTheme('system');
});
applyTheme(document.documentElement.dataset.themeMode || 'system');

function color(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function graphStyle() {
  return [
    {
      selector: 'node',
      style: {
        label: 'data(label)',
        color: color('--text'),
        'background-color': color('--success'),
        'border-color': color('--panel'),
        'border-width': 3,
        'font-size': 11,
        'text-wrap': 'wrap',
        'text-max-width': 110,
        'text-valign': 'bottom',
        'text-margin-y': 8,
        width: 44,
        height: 44,
      },
    },
    { selector: 'node[type = "Entity"]', style: { shape: 'round-rectangle', 'background-color': color('--accent') } },
    { selector: 'node[sensitivity = "local_only"]', style: { 'border-color': color('--local-only'), 'border-width': 5 } },
    { selector: 'node[resolvedStatus = "superseded"]', style: { 'background-color': color('--superseded'), shape: 'diamond' } },
    { selector: 'node[lifecycle = "archived"]', style: { 'background-color': color('--warning'), shape: 'hexagon' } },
    { selector: 'node:selected', style: { 'border-color': color('--focus'), 'border-width': 7 } },
    {
      selector: 'edge',
      style: {
        width: 2,
        'line-color': color('--border'),
        'target-arrow-color': color('--border'),
        'target-arrow-shape': 'triangle',
        'curve-style': 'bezier',
        label: 'data(type)',
        color: color('--muted'),
        'font-size': 8,
        'text-background-color': color('--panel'),
        'text-background-opacity': 1,
        'text-background-padding': 2,
      },
    },
    { selector: 'edge[explicit = false]', style: { 'line-style': 'dashed' } },
  ];
}

function showNotice(message, kind = 'warning') {
  notice.hidden = !message;
  notice.dataset.kind = kind;
  notice.textContent = message;
}

function renderDetails(data) {
  selectedNode = data;
  $('#timeline-button').disabled = !(data.entityId || data.conversationId);
  $('#details-title').textContent = data.label || data.id;
  const fields = [
    ['Type', data.type],
    ['Entity', data.entityId],
    ['Summary', data.summary],
    ['Lifecycle', data.lifecycle || data.resolvedStatus],
    ['Operational', data.operationallyEligible === false ? 'No' : 'Not restricted'],
    ['Confidence', data.confidence],
    ['Sensitivity', data.sensitivity],
    ['Scope', data.scope],
    ['Supersedes', data.supersedes?.join(', ')],
    ['Recorded', data.recordedAt],
  ].filter(([, value]) => value !== undefined && value !== null && value !== '');
  $('#details').className = '';
  $('#details').innerHTML = `<dl class="detail-list">${fields
    .map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(String(value))}</dd></div>`)
    .join('')}</dl>`;
}

function escapeHtml(value) {
  return value.replace(/[&<>'"]/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;',
  })[char]);
}

function renderGraph(payload) {
  const elements = [
    ...payload.nodes.map((node) => ({ data: node })),
    ...payload.edges.map((edge) => ({ data: edge })),
  ];
  if (graph) graph.destroy();
  graph = cytoscape({
    container: $('#graph'),
    elements,
    style: graphStyle(),
    layout: {
      name: 'cose',
      animate: false,
      randomize: false,
      fit: true,
      padding: 45,
    },
    minZoom: 0.2,
    maxZoom: 3,
  });
  graph.on('tap', 'node', (event) => renderDetails(event.target.data()));
  $('#graph-summary').textContent = `${payload.nodes.length} nodes · ${payload.edges.length} edges${payload.truncated ? ' · limited' : ''}`;
}

function renderJson(target, value) {
  target.className = 'audit-json';
  target.textContent = JSON.stringify(value, null, 2);
}

async function loadTimeline() {
  if (!selectedNode) return;
  const params = new URLSearchParams();
  if (selectedNode.entityId) params.set('entity_id', selectedNode.entityId);
  if (selectedNode.conversationId) params.set('conversation_id', selectedNode.conversationId);
  const target = $('#timeline-output');
  try {
    const result = await getJson(`/v1/explorer/timeline?${params}`);
    target.className = '';
    target.innerHTML = result.events.length
      ? `<ol class="event-list">${result.events.map((event) => `<li><time>${escapeHtml(event.timestamp ?? '')}</time><strong>${escapeHtml(event.label ?? event.id)}</strong><br>${escapeHtml(event.summary ?? '')}</li>`).join('')}</ol>`
      : '<p class="details-empty">No attributable timeline events.</p>';
  } catch (error) {
    target.className = 'details-empty';
    target.textContent = `Timeline unavailable: ${error.message}`;
  }
}

async function loadSnapshots() {
  try {
    const result = await getJson('/v1/explorer/snapshots');
    const options = result.snapshots.map((snapshot) => `<option value="${escapeHtml(snapshot.id)}">${escapeHtml(snapshot.id)}</option>`).join('');
    $('#snapshot-left').innerHTML = options;
    $('#snapshot-right').innerHTML = options;
    if (result.snapshots.length > 1) $('#snapshot-right').selectedIndex = 1;
    $('#diff-output').textContent = result.snapshots.length
      ? `${result.snapshots.length} snapshots available.`
      : 'No snapshots available.';
  } catch (error) {
    $('#diff-output').textContent = `Snapshot listing unavailable: ${error.message}`;
  }
}

async function compareSnapshots() {
  const left = $('#snapshot-left').value;
  const right = $('#snapshot-right').value;
  if (!left || !right) return;
  try {
    const result = await getJson(`/v1/explorer/snapshots/${encodeURIComponent(left)}/diff/${encodeURIComponent(right)}`);
    renderJson($('#diff-output'), result);
  } catch (error) {
    $('#diff-output').className = 'details-empty';
    $('#diff-output').textContent = `Snapshot comparison unavailable: ${error.message}`;
  }
}

async function inspectRequest() {
  const requestId = $('#request-id').value.trim();
  if (!requestId) return;
  try {
    const result = await getJson(`/v1/explorer/requests/${encodeURIComponent(requestId)}/context-sources`);
    renderJson($('#request-output'), result);
  } catch (error) {
    $('#request-output').className = 'details-empty';
    $('#request-output').textContent = `Request audit unavailable: ${error.message}`;
  }
}

async function getJson(path) {
  const response = await fetch(path, { headers: { accept: 'application/json' } });
  const body = await response.json();
  if (!response.ok) {
    const error = new Error(body.message || body.error || `HTTP ${response.status}`);
    error.code = body.error;
    throw error;
  }
  return body;
}

async function loadStats() {
  try {
    const stats = await getJson('/v1/explorer/stats');
    $('#stat-state').textContent = stats.state ?? 'Unknown';
    $('#stat-entries').textContent = stats.entries ?? '—';
    $('#stat-concepts').textContent = stats.concepts ?? '—';
    $('#stat-edges').textContent = stats.graphEdges ?? '—';
  } catch (error) {
    $('#stat-state').textContent = 'Unavailable';
  }
}

async function loadCapabilities() {
  const capabilities = await getJson('/v1/explorer/capabilities');
  adapterBadge.textContent = capabilities.synthetic ? 'Synthetic fixture' : 'Live · read only';
  if (!capabilities.graph) {
    showNotice('The live Agentix CLI exposes statistics and text recall, but not attributable graph records. The Explorer will not fabricate a knowledge graph. Use fixture mode for UI development until the structured read API exists.');
  }
  return capabilities;
}

async function loadGraph() {
  const params = new URLSearchParams();
  const query = $('#query').value.trim();
  const scope = $('#scope').value.trim();
  if (query) params.set('query', query);
  if (scope) params.append('scope', scope);
  params.set('provider', $('#provider').value);
  params.set('include_historical', $('#historical').checked ? 'true' : 'false');
  params.set('limit', '250');
  try {
    const result = await getJson(`/v1/explorer/graph?${params}`);
    showNotice('');
    renderGraph(result);
  } catch (error) {
    if (error.code === 'STRUCTURED_GRAPH_UNAVAILABLE') {
      showNotice('Structured graph data is unavailable from the current Agentix backend. No inferred or synthetic memory has been shown.');
      renderGraph({ nodes: [], edges: [], truncated: false });
      return;
    }
    showNotice(`Unable to load graph: ${error.message}`);
  }
}

$('#query-form').addEventListener('submit', (event) => {
  event.preventDefault();
  loadGraph();
});
$('#timeline-button').addEventListener('click', loadTimeline);
$('#diff-button').addEventListener('click', compareSnapshots);
$('#request-button').addEventListener('click', inspectRequest);

await Promise.all([loadCapabilities(), loadStats()]);
await loadSnapshots();
await loadGraph();
