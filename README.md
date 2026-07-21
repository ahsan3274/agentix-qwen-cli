# Agentix Memory — Master Report

**Date:** 2026-04-07
**Author:** Ahsan Tariq
**Status:** Phase 1 Complete | Phase 2 (Context Hierarchy) Evaluated
**Repo:** `~/Documents/github/agentix-memory/` (v1 stable), `~/Documents/github/agentix-memory-v2/` (v2 experiments)

---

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



## 1. Problem Statement

Current agent memory systems (OpenClaw, CrewAI, LangGraph) rely on brute-force context window stuffing:

| Problem | Impact |
|---------|--------|
| **12.5MB sessions.json** — 231K lines of raw conversation | Massive token waste per request |
| **No real compression** — TTL-based pruning + lossy XML summarization | Loses active task pointers and variables |
| **Isolated cron jobs** — zero shared context between runs | 84% of invocations send identical context |
| **No state isolation** — everything bleeds into one monolithic session | Context pollution across surfaces |
| **O(n²) scaling** — context costs grow with conversation length | Unsustainable at scale |

**Current cost:** ~$60-100/month on Bedrock input tokens, mostly wasted on repeated context.

---

## 2. Solution Architecture

### Core Concept: xLSTM Cognitive Sidecar

A stateless, file-persistent memory layer that sits between any agent framework and its LLM. Maintains a running matrix state and outputs a ~300 token **Cognitive Snapshot** — the distilled essence of all history.

**Token reduction:** ~70% per request (9,000-13,500 → ~3,300 tokens)
**Cost reduction:** ~$60/mo → ~$16/mo on Bedrock alone

### Architecture Diagram

```
Input (WhatsApp / Cron / CLI / Web)
         │
         ▼
┌─────────────────────┐
│    STATE ROUTER     │  ← Maps input → state file
│   (by surface/src)  │     main / coding / whatsapp/{phone} / cron/{job}
└─────────┬───────────┘
          │ state_id
          ▼
┌──────────────────────────────────────────────┐
│       MEMORY CONTROLLER (stateless)           │
│                                               │
│  1. Load .mlx state from disk                 │
│  2. sLSTM update ← new input (working mem)    │
│  3. mLSTM recall ← relevant long-term context │
│  4. Read-out head → Cognitive Snapshot        │
│  5. Save updated .mlx to disk                 │
│  6. Return snapshot                           │
└────────┬─────────────────────────────────────┘
         │
         ▼
┌──────────────────────────────────────────────┐
│           PROMPT ASSEMBLER                    │
│  [SOUL.md + IDENTITY.md]  ← static identity   │
│  [Cognitive Snapshot]      ← xLSTM output     │
│  [Current Input]           ← user message     │
└────────┬─────────────────────────────────────┘
         │
         ▼
    LLM API (MiniMax / Qwen3 / Claude / etc.)
```

### Core Components

| Component | Role | Lines | Status |
|-----------|------|-------|--------|
| **sLSTM** | Working memory — current task state, active variables | 120 | ✅ Validated |
| **mLSTM** | Long-term memory — d×d covariance matrix, O(1) complexity | 80 | ✅ Validated |
| **MemoryState** | Combines sLSTM + mLSTM, blend via recency weight | 60 | ✅ Validated |
| **TextEncoder** | MiniLM 384d → xLSTM dimension projection | 50 | ✅ Validated |
| **StateRouter** | Lazy-loads .mlx states by surface/source | 40 | ✅ Validated |
| **Storage** | .mlx serialization via compressed npz | 40 | ✅ Validated |
| **ReadoutHead** | StatsReadout (zero-shot) + LLMReadout (Bedrock/Ollama) | 120 | ✅ Validated |
| **EntryLog** | JSONL sidecar storing text entries per update | 30 | ✅ Validated |

### State File Organization

```
~/.agentix/states/
├── main.mlx                  # Primary agent session
├── coding.mlx                # Active dev work
├── research.mlx              # OSINT / investigation threads
├── whatsapp/
│   ├── 923331520312.mlx      # Per-contact memory
│   └── 436608115195.mlx      # Bot contact memory
├── cron/
│   ├── daily-analytics.mlx
│   ├── auto-task-runner.mlx
│   └── health-monitor.mlx
└── shared/
    └── global_context.mlx    # Cross-agent (Nova ↔ Hermes)
```

Each .mlx file: ~1.7 MB on disk for d=256, loaded in RAM on demand.

---

## 3. Phase 2: Context Hierarchy

### Problem with Flat Graph

Initial knowledge graph design created 200 nodes for 230 entries — near-zero dedup, only 3 edges, 0/7 recalls enriched. Flat node-per-entry model doesn't match real agent memory granularity.

### Solution: 3-Layer Context Hierarchy

```
Level 0: Entries (episodic — mLSTM handles these)
  "IP 44.206.131.89 updated"
  "SSH key path: ~/.ssh/tiktok-gateway-key.pem"

Level 1: Subcontexts (session clusters — natural groupings)
  "EC2 Setup" (entries 1-3)
  "SSH Hardening" (entries 4-6)

Level 2: Contexts (semantic themes — clustered from subcontexts)
  "Infrastructure" (EC2 Setup, SSH Hardening, Tailscale)
  "Cost Management" (AWS credits, Bedrock monitoring)

Level 3: Macro Edges (causal chains between contexts)
  [Infrastructure] --causes(5.0)→ [Cost Management]
  [Infrastructure] --enables(3.0)→ [Agent Communication]
```

### Consolidation Pipeline (Hourly Cron)

| Step | Action | Output |
|------|--------|--------|
| 1 | Group entries by section/file | 43 subcontexts |
| 2 | Embed each subcontext (MiniLM) | 43 × 384d vectors |
| 3 | Greedy clustering (similarity ≥ 0.35) | 15 context clusters |
| 4 | LLM names each context | Human-readable labels |
| 5 | Build macro edges (file co-occurrence + keyword inference) | 49 edges |

### Phase 2 Results

| Metric | Value |
|--------|-------|
| **Entries processed** | 230 |
| **Subcontexts created** | 43 (session grouping) |
| **Contexts (themes)** | 15 (semantic clustering) |
| **Compression** | 93.5% (230 → 15) |
| **Macro edges** | 49 |
| **Validation checks** | 15/16 passed |
| **Recall enrichment** | 3/4 queries enriched with context |

### Context Names Generated

Automation, Infrastructure, Ideas, Task Management, Snapshot Generation, Memory Management, Context Setup, Communication Preferences, Improvement, Data Analysis, AI Enhancement, Data Integration, Reliability Protocols, Skill Management, System Architecture

### Macro Edge Examples

```
[Automation] --causes(3)→ [Task Management]
[Infrastructure] --enables(1)→ [Ideas]
[Task Management] --causes(2)→ [AI Enhancement]
[Memory Management] --resolves(1)→ [Communication Preferences]
```

---

## 4. Evaluation Against Real Data

### Data Source

230 bullet-point entries from `~/.openclaw/workspace/memory/` across 9 markdown files (2026-Q1 through 2026-Q2). Real OpenClaw memory logs spanning March 25 – April 2, 2026.

### xLSTM Core Validation (Phase 1)

| Metric | Result |
|--------|--------|
| Update latency | 0.92 ms mean (54 real entries) |
| State isolation | Near-zero cross-correlation (0.06, -0.02, 0.05) |
| Numerical stability | Bounded after 100-step stress test |
| Persistence | Byte-accurate save/load roundtrip |
| Test coverage | 25 tests passing |

### Context Hierarchy Validation (Phase 2)

| Check | Result |
|-------|--------|
| Subcontexts created with entries | ✅ PASS |
| All subcontexts assigned to contexts | ✅ PASS (43/43) |
| Context compression (fewer contexts than subcontexts) | ✅ PASS |
| Macro edges exist | ✅ PASS (49) |
| Relation types found | ✅ PASS (4 of 5) |
| Subgraph extraction works | ✅ PASS |
| Format subgraph produces output | ✅ PASS |
| LLM-named contexts | ✅ PASS (15/15) |
| Majority readable names | ✅ PASS |
| **Total** | **15/16 passed** |

### Recall Quality

| Query | Words | Context Enriched | Time |
|-------|-------|------------------|------|
| (general) | 96 | ✅ Yes | 16.4s |
| AWS costs | 105 | ✅ Yes | 17.6s |
| technical issues | 107 | ❌ No | 18.7s |
| security | 76 | ✅ Yes | 16.6s |

---

## 5. Cost Analysis

### Per-Request Token Breakdown

| Component | Current | With Agentix | Reduction |
|-----------|---------|-------------|-----------|
| Recent turns (verbatim) | ~2,000 tok | ~500 tok | 75% |
| Older context (compacted) | ~3,000-8,000 tok | ~300 tok (snapshot) | 90%+ |
| Identity files | ~2,000 tok | ~2,000 tok | 0% |
| Memory files | ~1,500 tok | ~0 (baked in) | 100% |
| Current input | ~500 tok | ~500 tok | 0% |
| **Total per request** | **~9,000-13,500 tok** | **~3,300 tok** | **~70%** |

### Monthly Impact

| Source | Current | With Agentix | Savings |
|--------|---------|-------------|---------|
| Interactive sessions | ~$6.00 | ~$1.80 | $4.20 |
| WhatsApp messages | ~$12.00 | ~$3.60 | $8.40 |
| Cron jobs (300/day) | ~$36.00 | ~$10.80 | $25.20 |
| Context compaction | ~$6.00 | ~$0 | $6.00 |
| **Monthly total** | **~$60** | **~$16** | **$44** |

### Cost by Pricing Tier (When Promotional Pricing Expires)

| Tier | Rate/1M Input | Monthly Savings |
|------|---------------|----------------|
| MiniMax standard | $3.00 | $519/mo |
| Claude Haiku | $1.00 | $173/mo |
| Claude Sonnet 4 | $15.00 | $2,597/mo |

### Recall Cost

| Method | Cost per call | Monthly cost (967/day) |
|--------|---------------|----------------------|
| Bedrock MiniMax | ~$0.0005 | ~$14.50 |
| Local Ollama | ~$0.00 (electricity only) | ~$0.25-0.50 |

---

## 6. Implementation Status

### Phase 1: Core Module — ✅ Complete

| Component | Files | Tests | Status |
|-----------|-------|-------|--------|
| xLSTM memory (sLSTM + mLSTM) | `memory.py` (120 lines) | 25 tests | ✅ Validated |
| Text encoder (MiniLM) | `encoder.py` (50 lines) | — | ✅ Validated |
| Readout heads | `readout.py` (120 lines) | — | ✅ Validated |
| State router | `state.py` (40 lines) | — | ✅ Validated |
| Storage (.mlx) | `storage.py` (40 lines) | — | ✅ Validated |
| CLI interface | `cli.py` (100 lines) | — | ✅ Validated |
| Snapshot caching | `snapshot_cache.py`, `snapshot_cron.py` | — | ✅ Validated |
| Habit promoter | `habit_promoter.py` (210 lines) | — | ✅ Validated |
| Context checkpoint | `checkpoint.py` (170 lines) | — | ✅ Validated |

### Phase 2: Context Hierarchy — ✅ Evaluated

| Component | Files | Tests | Status |
|-----------|-------|-------|--------|
| Context graph | `context_graph.py` (452 lines) | 34 tests | ✅ Validated |
| Consolidation v2 | `consolidation_v2.py` (460 lines) | — | ✅ Evaluated |
| Hierarchy evaluation | `evaluate_hierarchy.py` | — | ✅ 15/16 checks |
| Total test coverage | — | 83 tests | ✅ All passing |

### Remaining Issues

| Issue | Impact | Fix Effort |
|-------|--------|------------|
| "Automation" dominates (36% of entries) | Medium — lopsided clustering | Low — cap cluster size or use affinity propagation |
| Deduplicated context names (3/15) | Low — cosmetic | Low — two-pass LLM naming |
| Cross-cutting queries not enriched | Low — correct behavior, no false connections | Medium — 2-hop subgraph or global context |
| Activation tracking not simulated | None — resolves in production | — |
| Edge relation inference too aggressive | Medium — "causes" dominates | Medium — confidence scoring or LLM-based inference |

---

## 7. OpenClaw Integration

### Pre-Existing Modifications

OpenClaw on this MacBook is already a de facto fork:
- 42 custom scripts (4,519 lines)
- 40 custom skills
- Version-locked at 2026.3.13 (auto-updates blocked)
- Custom context compaction, fallback chain, WhatsApp customizations

### Integration Path

| Approach | Scope | Lines Changed | Risk |
|----------|-------|---------------|------|
| **Conservative (no fork)** | Agentix as additive layer via ClawHub plugin | ~100 | Low |
| **Aggressive (fork)** | Replace prompt assembly pipeline | ~700 across 5 files | Medium |

### Fork Scope

| File | Change | Lines |
|------|--------|-------|
| `src/prompt/assemble.ts` | Replace file loading with Agentix hook | ~200 |
| `src/prompt/compaction.ts` | Disable or route to Agentix | ~150 |
| `src/session/manager.ts` | Add per-surface state routing | ~100 |
| `src/config/schema.ts` | Add agentix config block | ~50 |
| `src/plugins/agentix.ts` | New plugin (native integration) | ~200 |

### Risk Mitigation

| Risk | Mitigation |
|------|-----------|
| Agentix snapshot fails | Fallback to file loading (current behavior) |
| Snapshot produces garbage | Cached snapshot from previous request |
| Ollama unavailable | StatsReadout fallback (matrix statistics) |
| Fork breaks on update | Plugin architecture isolates changes to 5 files |

---

## 8. Future Work

### Phase 3: Policy-Based Tiered Memory

Three tiers per state with independent policies:

| Tier | Dimension | Decay λ | Purpose |
|------|-----------|---------|---------|
| **Episodic** | 64d / 64×64 | 0.95 | Immediate context, fast decay |
| **Semantic** | 128d / 128×128 | 0.995 | Learned patterns, lessons |
| **Domain** | 256d / 256×256 | 0.9999 | Permanent knowledge, preferences |

### Phase 4: Cross-Agent State Sharing

- Shared state directory for Nova ↔ Hermes
- Concurrent write safety (file locking)
- State sync via rsync

### Phase 5: Continuous Training Pipeline

- Collect (matrix_state, assistant_response) pairs from live operation
- Train SmallDecoder (MLP) to replace LLM-as-readout
- Eliminate recall API cost entirely (~$14.50/mo → $0)

---

## 9. References

### Research
- Beck, M. et al. (2024). xLSTM: Extended Long Short-Term Memory. *arXiv:2405.04517*
- Bardes, A. et al. (2024). Large Concept Models: Language Modeling in a Sentence Representation Space. *Meta FAIR*
- Collins, A.M. & Quillian, M.R. (1969). Retrieval time from semantic memory. *Journal of Verbal Learning and Verbal Behavior*
- LeCun, Y. (2025). V-JEPA: Video Joint Embedding Predictive Architecture. *Meta FAIR*

### Related Documents
- [[AGENTIX_MEMORY_COST_ANALYSIS_20260405]] — Real AWS billing data
- [[Strategic Blueprint - Agentix Memory System (v2.0)]] — Cognitive sidecar design
- [[AGENTIX_MEMORY_EVALUATION_20260405]] — Living evaluation report (decision log)

---



