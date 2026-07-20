# Agentix Qwen CLI

One local package containing:

- The tested modified Qwen Code 0.14.5 bundle.
- The Agentix read-only harness and Memory Explorer.
- A unified `agentix-coder` launcher.

The Agentix memory sidecar is deliberately not bundled. It remains an opaque
external service accessed through the documented `qwen-agentix` command.

The public memory policy and Explorer repository is
[`ahsan3274/agentix`](https://github.com/ahsan3274/agentix).

## Install

From a release tarball:

```bash
npm install -g ./agentix-qwen-cli-0.1.0.tgz
agentix-coder doctor
```

For repository development, `npm run assemble` refreshes the vendored artifacts
from sibling `qwen-code` and `agentix-harness` working trees. The repository
already includes the pinned tested artifacts required to run the committed
version.

## Commands

```bash
agentix-coder                   # Start coder with the live Explorer
agentix-coder chat [qwen args]  # Explicit coder command
agentix-coder explorer          # Live read-only Explorer
agentix-coder fixture           # Explorer with synthetic graph data
agentix-coder recall "query"    # Published Agentix recall command
agentix-coder stats             # Published Agentix statistics command
agentix-coder status            # Unified component status
agentix-coder doctor            # Installation and boundary checks
agentix-coder version           # Package and vendored versions
```

Explorer address: `http://127.0.0.1:4319`.
Set `AGENTIX_CODER_EXPLORER_URL=http://127.0.0.1:4320` to use another local
port. Fixture mode refuses to claim success when that address is occupied by a
live adapter.

## Safe conversation default

The unified launcher starts Qwen with:

```text
QWEN_AGENTIX_AUTO_TRAIN=0
QWEN_MEMORY_SNAPSHOT_DIR=~/.agentix-coder/short-term
```

This preserves Qwen's normal same-conversation history and compression. A new
conversation has no Agentix short-term snapshot, and the modified Qwen adapter
now preserves the complete curated history when no valid snapshot exists.

The global `qwen-main.md` snapshot is not injected as compressed conversation
history. Long-term memory remains available through `recall` until Agentix
publishes a structured, relevance-gated context endpoint suitable for automatic
system-level memory briefs.

## Build the package

```bash
npm run assemble
npm test
npm pack
```

The assembly step copies the current tested Qwen bundle and harness into
`vendor/`, copies third-party license files, calculates checksums, and archives
the modified Qwen working-tree overlay under `provenance/`.

No credentials or Agentix runtime memory are copied.
