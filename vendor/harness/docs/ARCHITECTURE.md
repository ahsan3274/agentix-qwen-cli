# Agentix Public Architecture

```mermaid
flowchart LR
  Q[Qwen Code] -->|published CLI boundary| A[Agentix adapter]
  A --> P[Policy projection]
  P --> E[Read-only Explorer]
  P --> R[Relevant context]
  S[Private memory sidecar] -. stats and recall .-> A
  F[Synthetic fixture] --> P
```

The public repository owns the adapter contract, lifecycle and privacy policy,
bounded graph projection, synthetic fixture, tests, and Explorer. The existing
memory sidecar is intentionally an opaque external dependency.

Policy resolution happens before ranking:

1. validate conversation scope;
2. apply privacy and provider visibility;
3. resolve explicit supersession and lifecycle state;
4. require semantic relevance;
5. bound the result size;
6. return attributable records or fail closed.
