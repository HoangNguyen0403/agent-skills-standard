# Agent Skills Standard: MCP 2.0 implementation plan

**Production delivery plan · Scope and subagent-driven execution approved · 3–5 engineering/QA weeks to release candidates.** Estimates exclude approval, client access and release scheduling. Skill reuse is not on the release path.

## 1. Decision for the engineering manager

Ship project-aware routing first to all supported clients. Ship native workflow discovery as a separate release for supported hosts, with existing CLI and MCP tools unchanged. Both releases keep delivering full skill bodies.

AGS returned one duplicate body in nine returns during the investigation and matched Angular guidance to a plain Node.js `server.ts`. These are examples, not savings estimates. The premium review identified a release risk: a server-side hash proves what AGS returned, not what the host retained. **Keep REQ-3 on hold; it does not block either release.**

**Approval record (2026-12-12):** The requesting operator approved this production plan: baseline measurement and project-aware routing, native workflow discovery as a separate release, and release qualification (REQ-1, REQ-2, REQ-4 and REQ-5). REQ-3 remains on hold. This approval covers scope only; it does not authorize implementation, spending or production release.

## 2. Delivery sequence

REQ-1 establishes the baseline. REQ-2 and REQ-4 can then proceed independently, with one implementation owner per release. REQ-5 qualifies each release separately; native discovery does not delay routing.

**Assignments:** The current orchestrator owns engineering coordination, integration and final verification. The routing implementer owns REQ-2; a separate native MCP implementer owns REQ-4. An independent QA reviewer owns the REQ-1 baseline and REQ-5 qualification evidence; neither implementer signs off on their own work. The requesting operator retains release approval. REQ-3 has no execution assignment.

**Execution approval (2026-12-12):** The requesting operator approved subagent-driven execution. Independent baseline preparation (REQ-1) precedes delivery. The routing-only exception below does not authorize paid evaluations, native MCP implementation or production release.

**REQ-1 checkpoint:** At source `595e83a84614c36f4e8b77fee92e08b9b38c972c`, 10 local tool-handler invocations confirmed the Angular false positive in plain Node and the mixed workspace’s API package; policy assertions passed in all 10. Thirty focused routing and tool tests passed.

**Routing gate approval (2026-12-12):** The requesting operator approved starting REQ-2 from the deterministic baseline. Host delivery, first-pass executable outcomes, correction time and cost stay unknown and release-blocking until QA captures the approved comparison against the pinned pre-change version. Native MCP implementation (REQ-4) is not authorized by this decision. REQ-3 remains on hold.

**Parser scope approval:** The requesting operator approved a syntax-aware implementation and Node 20 compatibility review for AC-2 after independent QA rejected raw-text matching. One justified parser dependency or bundle change is in scope. No implementation worker is authorized to bypass the provider fallback or independent review gates.

**Root-confinement approval:** The operator approved using AGS’s existing native ingress for AC-2. Enable suppression only where the verified ingress is available; otherwise return the full legacy guidance without reading routing files through a pathname fallback. Native MCP discovery (REQ-4) remains separate and is not authorized.

| Requirement and priority | Proposed lead / effort | Deliverable |
|---|---|---|
| REQ-1 · P0 · Establish baseline | QA · ½ week | Freeze Node, Angular, mixed-project, missing-manifest and no-specialist cases. Record expected mandatory rules, selected skills, host context where available, first-pass results and correction time. |
| REQ-2 · P0 · Ship accurate routing | MCP engineer · 1–1½ weeks | Add nearest-package framework detection to [SkillIndex](../../mcp/src/services/SkillIndex.ts). Scope the decision to each file’s package, record why a rule matched, and preserve existing routing when evidence is missing or ambiguous. Keep lookup inputs, response format and mandatory policy behavior unchanged. |
| REQ-3 · Held · Context reuse | Host engineer | No implementation or estimate in this release. Reopen design only when a host demonstrates it can observe the outgoing request; obtain separate implementation approval and pass AC-3 before any reuse release. |
| REQ-4 · P1 · Ship native workflows | MCP engineer · 1–2 weeks | Add [Skills over MCP](https://modelcontextprotocol.io/extensions/skills/overview) via a compatible SDK/adapter. Serve `brainstorm` and `code-review` from canonical workflow sources with versioned manifests and on-demand references. Enable only on supported configurations; keep legacy clients on existing tool access. |
| REQ-5 · P0 · Qualify each release | QA + engineering manager · ½ week | Compare baseline, routing only, native only and combined on the same frozen tasks and model settings. Report routing and native gains separately; exclude reuse from the comparison. |

## 3. Acceptance and release decision

| Check | Owner / verification | Pass condition |
|---|---|---|
| AC-1 → REQ-1 | QA / baseline review | Expected results and scoring are fixed before candidate runs. Report server returns separately from host-confirmed delivery; unavailable host measurements are unknown, not zero. |
| AC-2 → REQ-2 | QA / routing integration tests | Plain Node `server.ts` does not select Angular guidance; Angular still does, including when both packages are in one lookup. Uncertain project identity preserves current routing. No frozen case loses mandatory guidance or changes project policy behavior. Accepted bound (operator, 2026-12-14): a lookup over 32 files skips project-aware routing and returns the full legacy result; batching large lookups is a follow-up. |
| AC-3 → REQ-3 | Host engineer / future integration gate | Trusted host evidence at outgoing request assembly binds the retained current body to worker, project/worktree, context generation, skill identity and digest. Content change, compaction, truncation, reset, context switch, fresh worker or uncertain evidence forces full delivery. Re-evaluate policy on every lookup; unreadable mandatory guidance blocks dependent work. Report retained and returned bodies separately. Verify isolation, fallback and rollback; show value versus routing alone before reopening release scope. |
| AC-4 → REQ-4 | QA / client compatibility tests | Supported Claude Code discovers each workflow once and loads its declared references. Changed manifests resolve to current content; access denial and undeclared reads stay denied. Existing CLI and older MCP clients retain tool access over stdio and HTTP. |
| AC-5 → REQ-5 | Manager / release evidence review | Neither release may reduce first-pass executable success or miss mandatory guidance. Routing must lower correction-adjusted cost per success; retain 25% less skill context as a target, not an observed result. Native discovery must demonstrably remove a manual discovery step without increasing cost per success. Inconclusive evidence holds only the affected release. |

## 4. Controls and return on investment

**Before coding:** The technical lead and independent reviewer confirm package-boundary behavior for routing, and authorization, manifest isolation and client compatibility for native discovery. Subagent-driven execution approval does not authorize spend or production release.

**Release and rollback:** qualify each pinned candidate in non-production with the supported-client matrix. After separate release approval, enable each change independently. Watch for missing mandatory rules, stale content, lookup failures and client incompatibility. On regression, disable the affected change; restore the previous server pin if needed. QA reruns the failed checks before re-enabling.

**ROI example:** at 4,000 tasks/month, avoiding a 15-minute correction on 1% of tasks recovers 10 engineering hours/month. Compare measured token and correction savings with build and maintenance costs. Recovered capacity is not cash savings.

**Deferred:** shared HTTP index optimization, background evaluations, interactive approvals, dashboards and enterprise authorization. Revisit only with demonstrated demand.

### Task 2: Project-aware MCP routing

**Files:** `mcp/src/services/SkillIndex.ts`, `mcp/src/tools/index.ts`, `mcp/test/SkillIndex.spec.ts`, `mcp/test/Tools.spec.ts`.
**Scope / owned write set:** The four files above plus `mcp/package.json` and `pnpm-lock.yaml` only if needed for the approved parser. Keep changes in the MCP file lookup path; do not modify the catalog, CLI, native discovery or reuse.
**Inputs:** REQ-2 and AC-2, the pinned deterministic baseline and independent QA fixture matrix. Plain Node and ambiguous Angular+Nest manifests are root fixtures; mixed workspaces have separate Node and Angular package manifests.
**Outputs:** Deterministic package-aware routing over the existing file lookup, with preserved response and policy behavior and focused regression coverage.
**Real Ingress:** `loadSkillsForFiles` exercised through `mcp/test/Tools.spec.ts` on initialized project roots; `SkillIndex` covers legacy consumers and matcher behavior.
**Invariants:**
- Positive: Angular SSR and related guidance remain for Angular files; TypeScript and other mandatory rules plus project policy stay intact. Mixed-package requests retain applicable Angular guidance once regardless of order.
- Negative: Plain Node and the mixed API package do not select Angular SSR; the composite triggered solely by that false match disappears. Missing, malformed or ambiguous identity preserves legacy routing, as does a path that cannot safely be resolved in the project. Do not read manifests outside the project root.
**Gate / rollback:** previous pinned MCP server version; control: existing file-lookup response and mandatory rules remain intact; rollback: revert; reversibility: revertible
**Delegated method / stop:** Require syntax-aware evidence of a top-level runtime `node:` built-in import. Preserve legacy for inactive, type-only, malformed, unsupported or ambiguous source. Keep pinned fixtures and add an ordinary multi-statement Node server. Reject candidates that cannot ship on Node 20 or introduce an incompatible license. Do not generalize framework inference or suppress mandatory rules.
**Parser decision:** Pin [`@babel/parser@7.29.19`](https://registry.npmjs.org/@babel%2fparser/7.29.19) as a production dependency. Parse the entire bounded source as a TypeScript module without error recovery. Accept a top-level bare side-effect import of a `node:` built-in; distinguish it from an empty import clause and from type-only or erasable bindings. Keep the legacy response on parse failure.
**Root-confined reads:** Use the existing validated native ingress and walk from its project-directory capability using component-only no-follow operations. Read only bounded bytes from the regular-file descriptors it returns. Close all descriptors and directory capabilities; treat symlinks, unsupported hosts, missing assets and uncertain filesystem state as legacy fallback. Ascend past a manifest only on a confirmed not-found result. Verify the packaged positive on a supported host with validated assets and the legacy fallback with assets absent; neither path changes policy output or mandatory bodies.
**Package verification:** Outside the workspace, install the same packed MCP artifact with production dependencies only on Node 20.0.0 and a pinned late Node 20 patch. Record the tarball digest, runtimes, resolved parser tree and license notices. Run the installed `ags-mcp --version` and a real stdio `initialize` plus `load_skills_for_files` call against the positive and fallback fixtures. The existing publish job builds on Node 20 even though locked `tsup` declares a newer build runtime; resolve that discrepancy separately before release.
**Verification owner:** Implementer provides scoped RED/GREEN via `pnpm --filter ./mcp test test/SkillIndex.spec.ts test/Tools.spec.ts` and a production package smoke on Node 20. Orchestrator reruns focused checks after freeze; independent QA reviews AC-2 and parser compatibility evidence.
**Handoff / freeze:** Report FINAL with exact changes, commands and outcomes; stop editing before independent review.
**Correction route:** One evidence-backed correction for any failed AC-2 criterion; no scope expansion or premium fallback.
