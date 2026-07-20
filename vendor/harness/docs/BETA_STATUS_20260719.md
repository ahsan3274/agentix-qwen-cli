# Memory Explorer local beta status

Date: 19 July 2026

## Completed

- Published-interface inventory and required endpoint contracts.
- Short-term versus long-term memory separation.
- Zero-state new-conversation invariant.
- Lifecycle resolution before semantic relevance.
- Bounded read-only graph projection.
- Local/remote privacy filtering and derived sensitivity inheritance.
- Cytoscape.js graph interface with persistent System/Dark/Light themes.
- Search, scope filtering, historical toggle, evidence panel, timeline, snapshot
  comparison, and request-context audit.
- Synthetic development fixture clearly separated from real memory.
- Fifteen automated tests, including a 50,000-record bound test.

## Live-backend limitation

The installed Agentix public surface is CLI-only. It reports 2,240 entries but
currently exposes one concept and zero graph edges through statistics. It does not
provide structured records or provenance. The live Explorer therefore reports
capabilities and statistics but returns an explicit HTTP 501 for graph operations.

## Current Qwen integration issue

The Qwen adapter currently prefers a global `qwen-main.md` snapshot when no
explicit per-session directory is configured, drops completed turns from
model-facing history, and injects the snapshot as a synthetic user message. This
can treat cross-conversation long-term memory as same-conversation compression.

The harness design corrects this contractually, but the current Qwen adapter has
not yet been changed in this beta.

## Pending

- Structured Agentix read endpoints with stable IDs and provenance.
- Strict conversation-scoped short-term snapshot endpoint.
- Confirmed correction/supersession mutation endpoint.
- Authentication before any non-loopback deployment.
- Live integration after the backend publishes the required contracts.

No memory-sidecar implementation code or internal state was inspected.
