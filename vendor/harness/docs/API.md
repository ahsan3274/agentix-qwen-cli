# Read-only API

The server binds to `127.0.0.1` by default and sends `Cache-Control: no-store`.

## Live adapter

The live adapter uses only documented commands:

```text
qwen-agentix stats
```

It advertises the existence of text recall but does not execute recall for graph
projection because the current output does not supply stable record IDs,
provenance, lifecycle state, or sensitivity classifications.

Graph, timeline, snapshot, and request-audit routes return HTTP 501 with:

```json
{
  "error": "STRUCTURED_GRAPH_UNAVAILABLE"
}
```

## Fixture adapter

Set `AGENTIX_EXPLORER_FIXTURE=fixtures/memory-graph.json` to exercise all read
routes against synthetic records. Fixture responses are explicitly identified by
the capabilities route and must never be presented as actual memory.

## Bounded graph query

```http
GET /v1/explorer/graph?query=Hermes&scope=infrastructure&provider=local&include_historical=false&limit=250
```

`limit` is clamped to the range 1–500. Lifecycle resolution, privacy filtering,
scope filtering, and semantic eligibility occur before the returned ranking.

## Required future backend contract

The live backend must eventually provide stable IDs, provenance, valid time,
recorded time, confidence, sensitivity, supersession relationships, and explicit
versus inferred edge types. The harness will not reconstruct these by reading
internal files.
