# Technical design: safe AGS routing migration

**Status:** Approved by the accountable owner for the managed-host design. **Scope:** Phase 2 of the [approved plan](../prd/prd-repository-aware-skill-routing.md), baseline SHA-256 `292551755b5b21e6cb3286e1e8314e79c9f9a865b9d85106a7fd2792da279012`. One platform implementer owns the CLI/MCP change, with separate QA review. Package-aware routing, wider editor rollout and live model trials stay in their existing later phases.

## Decision for the owner

**Use a managed local pilot that verifies the actual MCP connection.** Sync can prepare and validate a manifest, but it cannot certify a server launched by an editor. A version check or a probe of a separate process proves nothing about that connection. If a host cannot verify or replace its live connection and reload its indexes, keep it in shadow mode. Prefer this over switching all installations at once or relying on an opt-in flag that old readers ignore.

## SRS-001 — Publish one coherent generation

**Source:** Plan step 2 and consistency check. CLI sync owns the writes. Reuse the [existing ownership and backup rules](../../ARCHITECTURE.md#adr-015-ownership-manifest-and-user-edit-preservation); do not add another user configuration or overwrite local edits to make activation pass.

Stage a versioned manifest with a generation ID, effective configuration fingerprint, resolved rule IDs and refs, routing semantics, overrides and exclusions, and project-relative paths and digests for selected bodies and generated indexes. Validate paths with existing project-root rules. Render the indexes from the same resolved rule set. Keep the manifest inactive at first; existing consumers continue to receive explicit legacy behavior, not a parity guarantee. A managed transition pauses consumers before changing visible indexes, verifies the staged set, then publishes a single generation pointer by atomic replacement. Serialize sync and recovery; an interruption must leave the last complete generation usable if still valid, or report a repair state. Never publish success over partial writes or ownership conflicts.

**Verification (consumer integration):** Clean install, upgrade, shadow-only and interrupted sync; check required and forbidden IDs for `.entity.ts`, `.spec.ts`, overrides, exclusions and composites at the generated-index and MCP surfaces.

## SRS-002 — Verify the running reader before activation

**Source:** Plan Phase 2 activation. The editor owns the [stdio subprocess](../../mcp/README.md#stdio-mode-default); [`ags-mcp --version`](../../cli/src/services/McpConfigService.ts#L171) checks a binary, not that subprocess. The managed host integration must call read-only `get_routing_status` on the **same MCP connection** used for skill requests. The response reports supported schema versions, the project identity, candidate generation and validation result. The host compares these with the selected project and generation, verifies the managed indexes, and confirms reload before resuming. No transcript or skill bodies enter the status response.

Missing tool, wrong project or generation, or unconfirmed reload leaves an initial candidate inactive. After activation, the managed host must repeat verification on reconnect, block incompatible readers, and never expose their directory-scan results. The MCP server must validate the active generation and bytes used for delivery before returning rules; on missing, corrupt or stale data, return a resync error, not legacy results. Fresh workers verify independently. Unmanaged launchers and direct file readers are outside this guarantee; do not activate a host that cannot pause or replace its legacy session.

**Verification (local host E2E):** Old CLI/new MCP, new CLI/old MCP, wrong project, stale index, corrupt data, reconnect to an old server, and a fresh worker on the correct generation. A probe of a separate new server must not pass the old session's gate.

## SRS-003 — Preserve exclusions during rollback

**Source:** Plan Phase 2 rollback. Keep delivery paused; use the CLI to rebuild or restore a matching routing set and indexes, applying **current** exclusions rather than restoring an old config. Resume only through the same live verification gate. Refuse managed downgrade if a retained excluded file can be rediscovered by an older reader. Leave delivery paused until resync produces a valid set; do not remove user files to force recovery.

**Verification (recovery E2E):** Exclude a retained skill after the prior generation, interrupt rollback, recover, and restart MCP. The skill must stay absent from both surfaces and required skills must still load. A protected-file conflict or incompatible rollback must leave delivery paused.

## Approval and delivery scope

The owner approved the local managed-host design at SHA-256 `4618bf33ab7f1afd51c5e00eda3d5a0f8c8f2a7f1d267849509289d929ee9f9e` and selected subagent-driven execution. This change delivers shadow publication and read-only status. Local Codex configuration discovery and direct stdio lookup did not establish an editor's ability to pause delivery, verify its own connection, or confirm index reload. Leave activation, managed rollback, and broader rollout gated until those controls are demonstrated on a managed host. No live activation, spending, or release is authorized by design approval.
