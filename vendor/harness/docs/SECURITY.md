# Security model

- Localhost binding is the default.
- There are no mutation routes in the beta.
- The live adapter invokes only the documented `stats` read command.
- Destructive `clear` and mutating `extract`, `train`, and `snapshot` commands are
  not reachable through HTTP.
- Static resources are local; Cytoscape.js is not loaded from a CDN.
- Responses disable caching and static pages use a restrictive Content Security
  Policy.
- Remote projections accept only `public` and `remote_allowed` records.
- Derived records inherit the most restrictive sensitivity of their inputs.
- Restricted local records require an explicit capability in the projection
  service; the current HTTP beta grants no such capability.
- Secret values are never valid graph content. A future backend may expose opaque
  secret references only.

Before allowing non-loopback binding, add authentication, origin checks, TLS or a
trusted local reverse proxy, request-rate limits, and an explicit authorization
model.

Before enabling corrections, require a preview token, explicit confirmation,
source provenance, immutable audit records, and `SUPERSEDES` relationships.
