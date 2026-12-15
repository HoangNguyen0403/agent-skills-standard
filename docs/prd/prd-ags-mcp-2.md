# Agent Skills Standard: MCP 2.0 implementation plan

**Production delivery plan · Scope and subagent-driven execution approved · 3–5 engineering/QA weeks to release candidates.** Estimates exclude approval, client access and release scheduling. Skill reuse is not on the release path.

## 1. Decision for the engineering manager

Ship project-aware routing first to all supported clients. Ship native workflow discovery as a separate release for supported hosts, with existing CLI and MCP tools unchanged. Both releases keep delivering full skill bodies.

AGS returned one duplicate body in nine returns during the investigation and matched Angular guidance to a plain Node.js `server.ts`. These are examples, not savings estimates. The premium review identified a release risk: a server-side hash proves what AGS returned, not what the host retained. **Keep REQ-003 on hold; it does not block either release.**

**Approved 2026-12-15 by operator override:** host-native reuse, opt-in, Claude Code first. The hold text above and the premium-review risk remain as history: what a host retains is now the host's own dedup decision, and this server only refrains from re-sending a body the host already holds. Building is authorized; no release until a logged-in proof run passes the rewritten AC-003.

**Approval record (2026-12-12):** The requesting operator approved this production plan: baseline measurement and project-aware routing, native workflow discovery as a separate release, and release qualification (REQ-001, REQ-002, REQ-004 and REQ-005). REQ-003 remains on hold. This approval covers scope only; it does not authorize implementation, spending or production release.

## 2. Delivery sequence

REQ-001 establishes the baseline. REQ-002 and REQ-004 can then proceed independently, with one implementation owner per release. REQ-005 qualifies each release separately; native discovery does not delay routing.

**Assignments:** The current orchestrator owns engineering coordination, integration and final verification. The routing implementer owns REQ-002; a separate native MCP implementer owns REQ-004. An independent QA reviewer owns the REQ-001 baseline and REQ-005 qualification evidence; neither implementer signs off on their own work. The requesting operator retains release approval. REQ-003 had no execution assignment until 2026-12-15: an MCP implementer now owns it on the operator override above, with the CLI mirror work separate.

**Execution approval (2026-12-12):** The requesting operator approved subagent-driven execution. Independent baseline preparation (REQ-001) precedes delivery. The routing-only exception below does not authorize paid evaluations, native MCP implementation or production release.

**REQ-001 checkpoint:** At source `595e83a84614c36f4e8b77fee92e08b9b38c972c`, 10 local tool-handler invocations confirmed the Angular false positive in plain Node and the mixed workspace’s API package; policy assertions passed in all 10. Thirty focused routing and tool tests passed.

**Routing gate approval (2026-12-12):** The requesting operator approved starting REQ-002 from the deterministic baseline. Host delivery, first-pass executable outcomes, correction time and cost stay unknown and release-blocking until QA captures the approved comparison against the pinned pre-change version. Native MCP implementation (REQ-004) is not authorized by this decision. REQ-003 remains on hold.

**Parser scope approval:** The requesting operator approved a syntax-aware implementation and Node 20 compatibility review for AC-002 after independent QA rejected raw-text matching. One justified parser dependency or bundle change is in scope. No implementation worker is authorized to bypass the provider fallback or independent review gates.

**Superseded (2026-12-14):** The operator approved replacing the syntax-aware import evidence with manifest-based evidence (see the REQ-002 evidence rule in the delivery status). The parser dependency is removed.

**Root-confinement approval:** The operator approved using AGS’s existing native ingress for AC-002. Enable suppression only where the verified ingress is available; otherwise return the full legacy guidance without reading routing files through a pathname fallback. Native MCP discovery (REQ-004) remains separate and is not authorized.

**Plan completion approval (2026-12-14):** The operator approved finishing the remaining plan with PRs raised:
- **Routing follow-ups:** the four review Nits on REQ-002 ship in PR #384.
- **Native discovery (REQ-004):** implemented by migrating the MCP server to the official TypeScript SDK v2 (`@modelcontextprotocol/server` 2.5.0, Apache-2.0, Node ≥20) and its `ext/skills` support. It ships as a separate PR.
- **Evaluations (REQ-001, REQ-005):** may run only on existing subscription quota within one 5-hour window. No pay-as-you-go API spend; use as few runs as possible.

Release approval remains separate. REQ-003 remains on hold until 2026-12-15, when the operator lifted it for an opt-in build only (see §1 and the delivery status).

**Context checkpoint for REQ-005 (2026-12-14; evidence for AC-001 and AC-005):** Real stdio `load_skills_for_files` calls compared the pre-change server (`595e83a8`) with the routing server on the frozen REQ-001 fixtures.

| Fixture | Skills | Context (chars) |
|---|---|---|
| Plain Node | 4 → 2 | 11,103 → 5,784 (−48%) |
| Mixed workspace, API package only | 4 → 2 | 11,103 → 5,784 (−48%) |
| Angular; mixed (both orders); mixed web only; no manifest; Angular+Nest; no specialist | unchanged | byte-identical |
| All 9 fixtures | — | 121,220 → 110,582 (−8.8%; ≈30.3k → 27.6k tokens at 4 chars/token) |

The two removed skills are Angular SSR and the performance-engineering composite it triggered, as AC-002 requires. TypeScript and best-practice rules stay. The 25% target holds only for affected lookups, so the real saving depends on how often lookups hit plain-Node packages.

**Outcome check for REQ-005 (2026-12-14, subscription quota only; evidence for AC-005):** four Codex runs (`gpt-5.6-luna`, medium effort): 2 tasks × 2 arms. The tasks are plain Node and the mixed workspace's API package. The arms are the pre-change response and the routing response, fed as loaded skills. Assertions were fixed before the runs: no Angular SSR advice, uses `node:http` `createServer`, JSON `/health`, and a 404 path.

| Task | Pre-change | Routing |
|---|---|---|
| Plain Node health server | pass (4/4) | pass (4/4) |
| Mixed workspace, API package | pass (4/4) | pass (4/4) |

Result: routing removed about 48% of skill context for these tasks with no loss in answer quality on this small sample. The sample is too small to show a quality *gain*. Per-run token usage was not captured: `parseUsageFromJsonl` returned `null` for this Codex CLI version (0.167.0), so cost per success is measured only through the deterministic context figures above.

Harness issues found, not fixed here:
- `codexRunner` checks stderr for quota errors, but Codex reports them as JSON on stdout, so a quota pause surfaces as an empty failure.
- Usage parsing returns `null` on Codex CLI 0.167.0.

**REQ-005 native discovery checklist (manual, interactive Claude Code ≥ v2.1.331):** Claude Code serves MCP skills only in interactive sessions, not in `claude -p`, GitHub Actions or the Agent SDK, so this part runs by hand. Use one supported model and the same project for both columns.

| Step | Pre-change server (tools only) | Native-skills server |
|---|---|---|
| 1. Start the `code-review` workflow on a small diff | Agent must call `list_workflows` then `get_workflow code-review` (2 tool calls) | `/ags:code-review` appears under `/skills` and runs directly |
| 2. Approval | none | one "Allow this version" prompt in Manual mode; none in auto mode |
| 3. Supporting reference loaded | via tool output | only when the skill asks for it (`resources/read`) |
| 4. Change the workflow source, reconnect | new body on next `get_workflow` | new digest; Claude Code prompts again for the changed version |
| 5. Older client (no extension) | tools work | tools still work, with unchanged output |

Pass: steps 1–5 behave as listed, with no extra tool round-trips and no rise in tokens for the same task. Record the tool-call count, prompt count and session tokens for each column. Status: not yet run. It needs an interactive, logged-in Claude Code session against MCP 0.10.x.

**Delivery status (2026-12-14):**
- REQ-002 routing and its review follow-ups: merged in PR #384, released in MCP 0.10.0.
- REQ-004 native discovery on SDK v2: merged in PR #386, released in MCP 0.10.0. MCP 0.10.1 restores draft-07 tool `inputSchema`s, which SDK v2 had changed to draft 2020-12, so the tool list is semantically identical to 0.9.0 for older hosts.
- Host checks on 0.10.0: Codex 0.167.0 discovered and called the tools in a real turn. Claude Code 2.1.346, Gemini CLI 0.42.0 and OpenCode 1.19.6 connect. Cursor, Copilot, Windsurf, Trae, Roo, Kiro and Antigravity were not exercised.
- REQ-002 evidence rule (merged after MCP 0.10.1; ships in the next MCP release): the Angular SSR correction applies when at least one package.json exists from the file up to the project root, every one of them is readable and declares neither @angular/core nor @angular/ssr, and no angular.json is on that path; any other state keeps the legacy match.
- REQ-001/REQ-005: deterministic context baseline and the minimal outcome check recorded above; the native-discovery checklist remains manual.
- REQ-003: hold lifted 2026-12-15 by operator override for host-native reuse (opt-in, Claude Code first, one PR into `develop`). Built but **not released**: publication stays blocked until a logged-in Claude Code proof run on the built version passes AC-003.

**REQ-003 design and evidence (2026-12-15).** Operator override lifted the hold for a bounded, opt-in build. The design moves body delivery into the host's own skill messages instead of MCP tool results.

Measurement conditions: Claude Code 2.1.346, Haiku, scratch projects with 100 AGS skills.

| Question | Result |
|---|---|
| Is today's nested install `.claude/skills/<category>/<skill>/SKILL.md` discovered as native skills? | **No: 0 of 100.** Claude Code discovers project skills only at `.claude/skills/<skill-name>/SKILL.md` ([skills documentation](https://code.claude.com/docs/en/skills), "Choose where skills load"). |
| Is a flat `.claude/skills/<category>-<skill>/SKILL.md` discovered? | **Yes: all 100**, invocable by name, e.g. `typescript-typescript-language`. |
| Cost of listing 100 skills per session | About **1,240 tokens** of total input (30,440 vs 29,203). Descriptions are trimmed to a 1%-of-context budget; every name is kept. |
| How an invoked skill enters context | The skill tool result is only `Launching skill: <name>` (47 chars); the body (3,118 chars) arrives as a separate user message, not a tool result. The silent tool-result clearing reported in [anthropics/claude-code#42542](https://github.com/anthropics/claude-code/issues/42542) targets tool results (inference from that mechanism). |
| Same skill invoked twice | Host dedup: `Skill /<name> is already loaded above; instructions unchanged.` (86 chars). |
| After `/compact` | The skill was not re-attached (the summary kept a paraphrase). Re-invoking re-sent the full body (3,177 chars) and the agent quoted the rule verbatim: host dedup is compaction-aware. |
| MCP `clientInfo` sent by Claude Code | `{"name":"claude-code","title":"Claude Code","version":"2.1.346"}`, protocol `2025-11-25`. |
| Fresh subagent's first invocation of a native skill (ADR-018 scenario) | **Passed.** Claude Code 2.1.346: the main agent invoked a canary-marked skill (full body, 3,177 chars), then a fresh general-purpose subagent invoked the same skill. The subagent's own transcript shows Claude Code delivered the full body (3,177 chars, canary present), not the "already loaded" note; it quoted the canary verbatim, and the canary was not in its task text. Host dedup is per context, not per session. |

Design: `mcp.context_reuse: off | native` in `.skillsrc` (default and any invalid value `off`, re-read per request); the CLI writes and prunes a byte-identical flat mirror only when the setting is `native` and Claude is a target; `load_skills_for_files` and `load_skills_for_keywords` return the tagged pointer when all three pointer conditions hold; the mirror is read only through the root-confined native ingress (no pathname fallback, no symlinks); the digest compared is SHA-256 of the raw mirror bytes against SHA-256 of the exact UTF-8 body string the server would return. The server serves the body unmodified apart from the provenance comment, so the comparison is byte-exact. On any mismatch, unreadable file, or unavailable ingress the full body is served. `get_skill`, `get_category_guide`, `get_workflow`, the native Skills extension and non-Claude-Code clients are unchanged. Client identity is read per request (protocol envelope) or from the server instance serving that connection, never across connections.

Residual risk: the pointer is an observation that this server did not send the body. It is not proof that the host retained or re-sent it, so AC-003 requires the host-side proof run before any release. A fresh subagent context must get the full body on its first invocation (the ADR-018 scenario). That check passed once on Claude Code 2.1.346 (evidence table above): the subagent received the full body and quoted a canary absent from its task text, so host dedup is per context, not per session. It stays a release-proof requirement for every host version a release depends on; a version that instead answers with its "already loaded" note, or otherwise withholds the text across contexts, makes native reuse unusable for delegation and the setting must stay `off`. Identity limits exposure further: stateless 2025-era HTTP serving creates a server instance per request, so such a connection carries no client identity and receives full bodies; only stdio (one instance per connection) and 2026-07-28 per-request envelopes supply it. Two delivery risks remain inside a session: only `SKILL.md` is digested, so a nested `references/` file edited in the installed package after a sync is not covered and the pointer can accompany a host copy with older references until the next `ags sync`; and a mid-session `ags sync` can rewrite the mirror while the session still holds the previous body, so re-invocation picks up the new text only when the host re-sends it. The config read has the routing cap: a `.skillsrc` over 64 KiB or unreadable disables the opt-in and returns full bodies.

| REQ ID | Requirement and priority | Proposed lead / effort | Deliverable |
|---|---|---|---|
| REQ-001 | P0 · Establish baseline | QA · ½ week | Freeze Node, Angular, mixed-project, missing-manifest and no-specialist cases. Record expected mandatory rules, selected skills, host context where available, first-pass results and correction time. |
| REQ-002 | P0 · Ship accurate routing | MCP engineer · 1–1½ weeks | Add nearest-package framework detection to [SkillIndex](../../mcp/src/services/SkillIndex.ts). Scope the decision to each file’s package, record why a rule matched, and preserve existing routing when evidence is missing or ambiguous. Keep lookup inputs, response format and mandatory policy behavior unchanged. |
| REQ-003 | Approved 2026-12-15 by operator override: host-native reuse, opt-in, Claude Code first | MCP engineer · bounded build | Emit a pointer instead of a body only when `.skillsrc` sets `mcp.context_reuse: native`, the client is `claude-code`, and the CLI-written flat mirror `.claude/skills/<category>-<id>/SKILL.md` is byte-identical to the body that would be returned. Any uncertainty keeps full delivery. **Previously held:** no implementation or estimate; reopen design only when a host demonstrates it can observe the outgoing request; obtain separate implementation approval and pass AC-003 before any reuse release. |
| REQ-004 | P1 · Ship native workflows | MCP engineer · 1–2 weeks | Add [Skills over MCP](https://modelcontextprotocol.io/extensions/skills/overview) via a compatible SDK/adapter. Serve `brainstorm` and `code-review` from canonical workflow sources with versioned manifests and on-demand references. Enable only on supported configurations; keep legacy clients on existing tool access. |
| REQ-005 | P0 · Qualify each release | QA + engineering manager · ½ week | Compare baseline, routing only, native only and combined on the same frozen tasks and model settings. Report routing and native gains separately; exclude reuse from the comparison. |

## 3. Acceptance and release decision

| AC ID | Requirement | Owner / verification | Pass condition |
|---|---|---|---|
| AC-001 | REQ-001 | QA / baseline review | Expected results and scoring are fixed before candidate runs. Report server returns separately from host-confirmed delivery; unavailable host measurements are unknown, not zero. |
| AC-002 | REQ-002 | QA / routing integration tests | Plain Node `server.ts` does not select Angular guidance; Angular still does, including when both packages are in one lookup. Uncertain project identity preserves current routing. No frozen case loses mandatory guidance or changes project policy behavior. Bound: package identity is resolved once per directory per request, and a lookup with more than 256 candidate files returns the full legacy result. |
| AC-003 | REQ-003 | MCP engineer / host proof run gate | A pointer is returned only when the setting is `native`, the client's `clientInfo.name` is exactly `claude-code`, and the mirror body's SHA-256 equals the SHA-256 of the body the server would otherwise return; every other condition — setting off or invalid, another or unknown client, missing, symlinked, non-regular or oversized mirror, one-byte difference, ingress unavailable — returns the full body. Host-side dedup is verified in a logged-in Claude Code session on the built version: re-invoking a skill returns the host's "already loaded" note, and after `/compact` the host re-sends the full body instead of assuming retention. **A fresh subagent context must receive the full body on its first invocation (ADR-018 scenario); an "already loaded" note or any withholding across contexts fails this criterion and keeps the setting `off`. Recorded once on Claude Code 2.1.346 (see the evidence table); every release proof run must repeat it on the version that release supports.** A pointer is never reported as a returned body; the audit lists delegated skills separately. Isolation (an HTTP client cannot inherit another client's identity; a 2025-era stateless HTTP connection has no identity and gets full bodies), `get_skill`/category-guide/workflow full delivery, and fallback on every uncertainty are covered by tests. AC-001 and AC-005 still compare reuse only outside the routing releases. **Previously:** trusted host evidence at outgoing request assembly binds the retained current body to worker, project/worktree, context generation, skill identity and digest; content change, compaction, truncation, reset, context switch, fresh worker or uncertain evidence forces full delivery. |
| AC-004 | REQ-004 | QA / client compatibility tests | Supported Claude Code discovers each workflow once and loads its declared references. Changed manifests resolve to current content; access denial and undeclared reads stay denied. Existing CLI and older MCP clients retain tool access over stdio and HTTP. |
| AC-005 | REQ-005 | Manager / release evidence review | Neither release may reduce first-pass executable success or miss mandatory guidance. Routing must lower correction-adjusted cost per success; retain 25% less skill context as a target, not an observed result. Native discovery must demonstrably remove a manual discovery step without increasing cost per success. Inconclusive evidence holds only the affected release. |

## 4. Controls and return on investment

**Before coding:** The technical lead and independent reviewer confirm package-boundary behavior for routing, and authorization, manifest isolation and client compatibility for native discovery. Subagent-driven execution approval does not authorize spend or production release.

**Release and rollback:** qualify each pinned candidate in non-production with the supported-client matrix. After separate release approval, enable each change independently. Watch for missing mandatory rules, stale content, lookup failures and client incompatibility. On regression, disable the affected change; restore the previous server pin if needed. QA reruns the failed checks before re-enabling.

**ROI example:** at 4,000 tasks/month, avoiding a 15-minute correction on 1% of tasks recovers 10 engineering hours/month. Compare measured token and correction savings with build and maintenance costs. Recovered capacity is not cash savings.

**Deferred:** shared HTTP index optimization, background evaluations, interactive approvals, dashboards and enterprise authorization. Revisit only with demonstrated demand.

### Task 2: Project-aware MCP routing

**Files:** `mcp/src/services/SkillIndex.ts`, `mcp/src/tools/index.ts`, `mcp/test/SkillIndex.spec.ts`, `mcp/test/Tools.spec.ts`.
**Scope / owned write set:** The four files above plus `mcp/package.json` and `pnpm-lock.yaml` only if needed for the approved parser. Keep changes in the MCP file lookup path; do not modify the catalog, CLI, native discovery or reuse.
**Inputs:** REQ-002 and AC-002, the pinned deterministic baseline and independent QA fixture matrix. Plain Node and ambiguous Angular+Nest manifests are root fixtures; mixed workspaces have separate Node and Angular package manifests.
**Outputs:** Deterministic package-aware routing over the existing file lookup, with preserved response and policy behavior and focused regression coverage.
**Real Ingress:** `loadSkillsForFiles` exercised through `mcp/test/Tools.spec.ts` on initialized project roots; `SkillIndex` covers legacy consumers and matcher behavior.
**Invariants:**
- Positive: Angular SSR and related guidance remain for Angular files; TypeScript and other mandatory rules plus project policy stay intact. Mixed-package requests retain applicable Angular guidance once regardless of order.
- Negative: Plain Node and the mixed API package do not select Angular SSR; the composite triggered solely by that false match disappears. Missing, malformed or ambiguous identity preserves legacy routing, as does a path that cannot safely be resolved in the project. Do not read manifests outside the project root.
**Gate / rollback:** previous pinned MCP server version; control: existing file-lookup response and mandatory rules remain intact; rollback: revert; reversibility: revertible
**Delegated method / stop:** Require syntax-aware evidence of a top-level runtime `node:` built-in import. Preserve legacy for inactive, type-only, malformed, unsupported or ambiguous source. Keep pinned fixtures and add an ordinary multi-statement Node server. Reject candidates that cannot ship on Node 20 or introduce an incompatible license. Do not generalize framework inference or suppress mandatory rules.
**Parser decision:** Pin [`@babel/parser@7.29.19`](https://registry.npmjs.org/@babel%2fparser/7.29.19) as a production dependency. Parse the entire bounded source as a TypeScript module without error recovery. Accept a top-level bare side-effect import of a `node:` built-in; distinguish it from an empty import clause and from type-only or erasable bindings. Keep the legacy response on parse failure.

**Superseded (2026-12-14):** The import-evidence method and the parser decision above no longer apply. The correction now requires at least one package.json from the file up to the project root, every one of them readable and free of @angular/core and @angular/ssr, and no angular.json on that path; it reads every manifest on the path instead of stopping at the nearest one. @babel/parser is no longer a dependency.

**Root-confined reads:** Use the existing validated native ingress and walk from its project-directory capability using component-only no-follow operations. Read only bounded bytes from the regular-file descriptors it returns. Close all descriptors and directory capabilities; the project root is canonicalized first; symlinks below it still fall back, as do unsupported hosts, missing assets and uncertain filesystem state. Ascend past a manifest only on a confirmed not-found result. Verify the packaged positive on a supported host with validated assets and the legacy fallback with assets absent; neither path changes policy output or mandatory bodies.
**Package verification:** Outside the workspace, install the same packed MCP artifact with production dependencies only on Node 20.0.0 and a pinned late Node 20 patch. Record the tarball digest, runtimes, resolved parser tree and license notices. Run the installed `ags-mcp --version` and a real stdio `initialize` plus `load_skills_for_files` call against the positive and fallback fixtures. The existing publish job builds on Node 20 even though locked `tsup` declares a newer build runtime; resolve that discrepancy separately before release.
**Verification owner:** Implementer provides scoped RED/GREEN via `pnpm --filter ./mcp test test/SkillIndex.spec.ts test/Tools.spec.ts` and a production package smoke on Node 20. Orchestrator reruns focused checks after freeze; independent QA reviews AC-002 and parser compatibility evidence.
**Handoff / freeze:** Report FINAL with exact changes, commands and outcomes; stop editing before independent review.
**Correction route:** One evidence-backed correction for any failed AC-002 criterion; no scope expansion or premium fallback.

### Task 4: Native workflow discovery

**Files:** `mcp/package.json`, `pnpm-lock.yaml`, `mcp/src/server.ts`, `mcp/src/http.ts`, `mcp/src/index.ts`, a new `mcp/src/skills/` module, and the MCP tests that import the SDK (`http-transport`, `retrospective-http-transport`, `retrospective-slice`, `skill-delivery`) plus new native-skills tests.
**Scope / owned write set:** Only the files above. Replace `@modelcontextprotocol/sdk` 1.x with `@modelcontextprotocol/server` 2.5.0, pinned exactly. Do not change tool names, input schemas, tool output, policy behavior, routing logic, the CLI, the skills catalog or native ingress code.
**Inputs:** REQ-004 and AC-004, the [Skills extension](https://modelcontextprotocol.io/extensions/skills/overview) (SEP-2640, Final), the SDK's `ext/skills` and `ext/skills/node` exports, and the existing `lookupWorkflow`/`scanWorkflows` resolution behind `get_workflow`.
**Outputs:** An MCP server on SDK v2 that keeps every existing tool and serves `brainstorm` and `code-review` as Skills-extension skills with complete manifests, while older clients keep tool access.
**Real Ingress:** Real stdio and Streamable HTTP clients: `initialize`, tool calls, `skills/list`, `skills/get` and `resources/read` against the built server.
**Invariants:**
- Positive: The server declares the `resources` capability and `io.modelcontextprotocol/skills`. Each served skill's `SKILL.md` and supporting files appear in its manifest with correct SHA-256 digest and size. Its frontmatter `name` matches its directory segment. Responses carry `resultType`, `ttlMs` and `cacheScope`. Content comes from the same canonical workflow source as `get_workflow`, so a source change produces a new digest.
- Negative: Only declared manifest files are readable, so traversal, undeclared paths and other workflows return an error. Existing tools and their outputs don't change for clients that never negotiate the extension. No file is read ahead of a request.
**Gate / rollback:** previous pinned MCP server release; control: native skills only on clients that negotiate the extension, tools unchanged; rollback: revert; reversibility: revertible
**Delegated method / stop:** Prefer the SDK's `SkillCatalog` and `SkillsExtension` over hand-rolled handlers. Keep CommonJS output and Node 20 support. Stop and report if the SDK v2 migration requires changing a tool contract, dropping a protocol version older clients use, or a dependency with an incompatible license.
**Verification owner:** Implementer runs the full MCP test suite, `tsc --noEmit`, scoped lint and format, and the build. Orchestrator reruns these after freeze and performs packed Node 20.0.0 and late-20 stdio and HTTP smoke tests, covering tools on an older client plus `skills/list`, `skills/get` and `resources/read`. Independent QA reviews AC-004.
**Handoff / freeze:** Report FINAL with exact changes, commands and outcomes; stop editing before independent review.
**Correction route:** One evidence-backed correction for any failed AC-004 criterion; then escalate to the next eligible route.
