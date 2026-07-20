# Agentix Coder Architecture

Date: 2026-07-20

## Package boundary

`agentix-qwen-cli` combines the tested modified Qwen Code bundle and the
read-only Agentix Memory Explorer behind one launcher. The Agentix memory
sidecar is an external dependency and is accessed only through its published
`qwen-agentix` command. Its implementation, runtime database, snapshots, and
credentials are not included in this package.

## Runtime flow

```text
agentix-coder
  |-- starts/reuses Agentix Explorer on localhost
  |-- starts vendored Qwen Code
  |-- points Qwen at an isolated short-term snapshot directory
  `-- stops the Explorer it started when Qwen exits

agentix-coder recall/stats
  `-- calls the external qwen-agentix interface
```

The default Explorer URL is `http://127.0.0.1:4319`. Override it with
`AGENTIX_CODER_EXPLORER_URL` when another instance occupies that address.

## Memory behavior

- Same-conversation short-term context remains Qwen's curated message history
  and standard compression path.
- A zero-state conversation preserves its complete curated history when no
  valid Agentix snapshot exists.
- Global long-term snapshots are not substituted for conversation history.
- Automatic Agentix training is disabled in the unified launcher until a
  structured, relevance-gated backend interface is available.
- Long-term recall remains available explicitly with `agentix-coder recall`.
- The live Explorer fails closed for graph routes when the external CLI cannot
  provide structured, attributable records; it does not fabricate a graph.

## Configuration and updates

The launcher disables Qwen's automatic updater for the vendored build. It may
read an existing Model Studio credential from `~/.qwen/settings.json` at
runtime and passes it only to the Qwen child process. The credential is never
printed or copied into the package.

## Reproducibility

`provenance/build-manifest.json` records the Qwen source commit, dirty state,
and bundle checksum. The tracked patch and modified working-tree overlay are
included so the local behavior can be reconstructed without relying on the
current working directory.
