import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { URL } from 'node:url';
import { fileURLToPath } from 'node:url';
import { AgentixCliAdapter } from './adapters/agentixCli.js';
import { FixtureProvider } from './adapters/fixtureProvider.js';
import { projectGraph } from './domain/projection.js';

const host = process.env.AGENTIX_HARNESS_HOST || '127.0.0.1';
const port = Number.parseInt(process.env.AGENTIX_HARNESS_PORT || '4319', 10);
const provider = process.env.AGENTIX_EXPLORER_FIXTURE
  ? new FixtureProvider(process.env.AGENTIX_EXPLORER_FIXTURE)
  : new AgentixCliAdapter();
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const staticFiles = new Map([
  ['/', ['public/index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['public/app.js', 'text/javascript; charset=utf-8']],
  ['/styles.css', ['public/styles.css', 'text/css; charset=utf-8']],
  [
    '/vendor/cytoscape.esm.min.mjs',
    ['node_modules/cytoscape/dist/cytoscape.esm.min.mjs', 'text/javascript; charset=utf-8'],
  ],
]);

function json(response, status, body) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.end(JSON.stringify(body, null, 2));
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host ?? host}`);
  try {
    if (request.method !== 'GET') {
      return json(response, 405, { error: 'METHOD_NOT_ALLOWED' });
    }
    if (url.pathname === '/health') {
      return json(response, 200, { status: 'ok', readOnly: true });
    }
    if (staticFiles.has(url.pathname)) {
      const [relativePath, contentType] = staticFiles.get(url.pathname);
      const body = await fs.readFile(path.join(projectRoot, relativePath));
      response.writeHead(200, {
        'content-type': contentType,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      });
      response.end(body);
      return;
    }
    if (url.pathname === '/v1/explorer/capabilities') {
      return json(response, 200, provider.capabilities());
    }
    if (url.pathname === '/v1/explorer/stats') {
      return json(response, 200, await provider.stats());
    }
    if (url.pathname === '/v1/explorer/graph') {
      const graph = await provider.getGraph();
      const scopes = url.searchParams.getAll('scope');
      const result = projectGraph(graph, {
        query: url.searchParams.get('query') ?? '',
        scopes,
        providerClass: url.searchParams.get('provider') ?? 'local',
        includeHistorical: url.searchParams.get('include_historical') === 'true',
        limit: url.searchParams.get('limit') ?? 250,
      });
      return json(response, 200, result);
    }
    const nodeMatch = url.pathname.match(/^\/v1\/explorer\/node\/([^/]+)$/);
    if (nodeMatch) {
      const node = await provider.getNode(decodeURIComponent(nodeMatch[1]));
      return node
        ? json(response, 200, node)
        : json(response, 404, { error: 'NODE_NOT_FOUND' });
    }
    if (url.pathname === '/v1/explorer/timeline') {
      const timeline = await provider.getTimeline({
        entityId: url.searchParams.get('entity_id') ?? undefined,
        conversationId: url.searchParams.get('conversation_id') ?? undefined,
      });
      return json(response, 200, { events: timeline });
    }
    if (url.pathname === '/v1/explorer/snapshots') {
      return json(response, 200, { snapshots: await provider.getSnapshots() });
    }
    const diffMatch = url.pathname.match(
      /^\/v1\/explorer\/snapshots\/([^/]+)\/diff\/([^/]+)$/,
    );
    if (diffMatch) {
      const result = await provider.diffSnapshots(
        decodeURIComponent(diffMatch[1]),
        decodeURIComponent(diffMatch[2]),
      );
      return result
        ? json(response, 200, result)
        : json(response, 404, { error: 'SNAPSHOT_NOT_FOUND' });
    }
    const requestMatch = url.pathname.match(
      /^\/v1\/explorer\/requests\/([^/]+)\/context-sources$/,
    );
    if (requestMatch) {
      const result = await provider.getContextSources(
        decodeURIComponent(requestMatch[1]),
      );
      return result
        ? json(response, 200, result)
        : json(response, 404, { error: 'REQUEST_NOT_FOUND' });
    }
    return json(response, 404, { error: 'NOT_FOUND' });
  } catch (error) {
    const code = error?.code ?? 'INTERNAL_ERROR';
    return json(response, code === 'STRUCTURED_GRAPH_UNAVAILABLE' ? 501 : 500, {
      error: code,
      message: error instanceof Error ? error.message : String(error),
    });
  }
});

server.listen(port, host, () => {
  console.log(`Agentix harness listening on http://${host}:${port}`);
  console.log(`Adapter: ${provider.capabilities().adapter}; read-only mode`);
});
