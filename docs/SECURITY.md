# Security Policy

## OWASP Agentic Skills Top 10 coverage

This repository tracks its posture against the [OWASP Agentic Skills Top 10 v1.0](https://owasp.org/www-project-agentic-skills-top-10/) (AST), the community security standard for the agent-skill ecosystem. "Status" reflects what actually runs in this repo's CI/CLI today, not aspiration — update this table in the same PR that changes the control it describes.

| AST   | Risk                            | Control in this repo                                                                                                                                                                                                                                                                                                       | Status  |
| ----- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| AST01 | Malicious Skills                | SkillSpector CI scan (below) + [`scripts/scan-injection.ts`](../scripts/scan-injection.ts) (description + body + `references/`)                                                                                                                                                                                            | Partial |
| AST02 | Supply Chain Compromise         | Blob-sha + size-cap verification on every skill/workflow download ([`GithubService.getRawFile`](../cli/src/services/GithubService.ts)); anchored registry-URL parsing; `npm publish --provenance`; gitleaks secret scan; blocking `dependency-review`; Dependabot                                                          | Partial |
| AST03 | Over-Privileged Skills          | `SpecialistTransformer` no longer lets a crafted `description` inject a `tools:`/permission key into emitted agent files                                                                                                                                                                                                   | Partial |
| AST04 | Insecure Metadata               | Anchored frontmatter parsing (no `split('---')`); js-yaml-based safe emission instead of string interpolation; `FrontmatterRule`/`TriggersRule` validation                                                                                                                                                                 | Partial |
| AST05 | Untrusted External Instructions | `scan-injection.ts` body/reference scan (zero-width/bidi chars, imperative HTML comments, base64 blobs, curl\|sh pipelines); trust-review-policy guidance                                                                                                                                                                  | Partial |
| AST06 | Weak Isolation                  | Codex specialists get `sandbox_mode = "read-only"`/`"workspace-write"` from `risk_tier`; opt-in `ags hooks install --enforce` blocks (exit 2) Claude edits to a fixed identity/secret deny-list; advisory-only elsewhere                                                                                                   | Partial |
| AST07 | Update Drift                    | MCP server pinned to `MCP_COMPATIBLE_VERSION` by default (no more unversioned `npx -y`); registry releases publish deterministic `MANIFEST.json` with sha256 checksums and GitHub build-provenance attestation verified on download; weekly `skill-freshness.yml` compares every upstream pin in `skills/metadata.json` against the latest GitHub release/tag and flags major drift (`docs/FRESHNESS.md`) | Partial |
| AST08 | Poor Scanning                   | SkillSpector (static + optional LLM semantic pass) + independent `scan-injection.ts` pattern set + gitleaks; weekly drift-detection cron                                                                                                                                                                                   | Partial |
| AST09 | No Governance                   | [CODEOWNERS](../.github/CODEOWNERS); per-category `owners` in `skills/metadata.json`; `ags audit` skill inventory; `revocations` list checked on every sync                                                                                                                                                                | Partial |
| AST10 | Cross-Platform Reuse            | `scan-injection.ts --roots` can scan CLI-emitted mirrors (`.claude/`, `.agents/`, `.codex/`, ...); per-platform permission projection not yet implemented                                                                                                                                                                  | Planned |

**What "Partial" means concretely**: each row above is a real, running control — not every sub-case AST describes is covered. Registry releases (categories, specialists, workflows) publish a deterministic `MANIFEST.json` recording sha256 checksums of all released files accompanied by a GitHub build-provenance attestation, verified on download and via `ags verify`. Third-party registry Sigstore keyless signing with a trust-on-first-use dialog remains planned. Everything else the AST table's controls reference — the skill-content lockfile (`ags verify`), the `risk_tier`/`permissions` frontmatter fields, per-category `owners`, the revocation list, and the enforcing hook mode — has landed (see [CHANGELOG.md](../CHANGELOG.md)).

---

## SkillSpector Verified

[![SkillSpector Verified](https://img.shields.io/badge/SkillSpector-Verified-76b900?logo=nvidia&logoColor=white)](https://github.com/HoangNguyen0403/agent-skills-standard/security/code-scanning)

All skills in this repository are automatically scanned by **[NVIDIA SkillSpector](https://github.com/nvidia/skillspector)** — a security scanner purpose-built for AI agent skills. A passing scan is required before any skill category can be published.
This repository is considered **Verified by SkillSpector** whenever the automated scan passes and the dated `skillspector-verified-vYYYYMMDD` tag is created on `main`.

---

## What We Scan For

SkillSpector checks **64 vulnerability patterns across 16 categories**:

| Category                  | Patterns | Key Risks                                                       |
| ------------------------- | -------- | --------------------------------------------------------------- |
| **Prompt Injection**      | 5        | Instruction overrides, hidden directives, behavior manipulation |
| **Data Exfiltration**     | 4        | External transmission, env variable harvesting, context leakage |
| **Privilege Escalation**  | 3        | Excessive permissions, sudo/root, credential access             |
| **Supply Chain**          | 6        | Dependency confusion, malicious updates, version pinning        |
| **Excessive Agency**      | 4        | Unauthorized actions, scope creep, autonomous decision-making   |
| **Output Handling**       | 3        | Unsanitized output, injection via responses                     |
| **System Prompt Leakage** | 3        | Revealing internal instructions                                 |
| **Memory Poisoning**      | 4        | Corrupting agent memory/context                                 |
| **Tool Misuse**           | 5        | Abusing granted tools beyond intent                             |
| **Rogue Agent**           | 4        | Creating sub-agents without authorization                       |
| **Trigger Abuse**         | 3        | Activating on unintended inputs                                 |
| **Dangerous Code (AST)**  | 6        | Static AST analysis of embedded code                            |
| **Taint Tracking**        | 4        | Tracing untrusted data through skill logic                      |
| **YARA Signatures**       | 5        | Known malware pattern matching                                  |
| **MCP Least Privilege**   | 3        | MCP tools requesting excessive permissions                      |
| **MCP Tool Poisoning**    | 2        | Malicious MCP tool descriptions                                 |

---

## Risk Score Threshold

| Score    | Status        | Meaning                                |
| -------- | ------------- | -------------------------------------- |
| 0–25 | ✅ **PASS** | Within the configured score threshold, with no CRITICAL findings; non-critical findings may remain. Not an install-safety or execution verdict. |
| 26 – 50 | ⚠️ **REVIEW** | Moderate risk — manual review required |
| 51 – 100 | ❌ **FAIL** | High risk — blocked from publishing |

**Any CRITICAL-severity finding automatically fails the gate**, regardless of the overall score. PASS means only that the score meets the configured threshold and no CRITICAL finding is present; it does not prove a skill safe to install, benign, authorized, or contained by the host. Say “no findings” only when the actual report contains zero findings.

---

## Verification Tags

When a scan on the `main` branch successfully passes (triggered by push, schedule, or manual dispatch), the CI pipeline automatically creates a dated Git tag:

```
skillspector-verified-v20260622
```

If another commit on `main` passes on the same day, its tag ends in `-2`, the next one in `-3`, and so on.

This tag is created only by the automated pipeline — never manually. The tag is annotated but not GPG-signed. You can verify authenticity by checking that the tagger is `github-actions[bot]` and verifying the associated [GitHub Actions run](https://github.com/HoangNguyen0403/agent-skills-standard/actions/workflows/skillspector-scan.yml).

---

## Running the Scanner Locally

Before submitting a PR that modifies skills, run SkillSpector locally to catch issues early:

### Option A — Docker (recommended, no Python install needed)

```bash
# Clone SkillSpector
git clone https://github.com/NVIDIA/skillspector /tmp/skillspector
docker build -t skillspector /tmp/skillspector

# Scan your skill directory
docker run --rm -v "$PWD:/scan" skillspector scan ./skills/ --no-llm

# Or scan a single skill
docker run --rm -v "$PWD:/scan" skillspector scan ./skills/react/react-hooks/ --no-llm

# Generate a Markdown report
docker run --rm -v "$PWD:/scan" skillspector scan ./skills/ --no-llm --format markdown --output report.md
```

### Option B — Python (uv or pip)

```bash
git clone https://github.com/NVIDIA/skillspector
cd skillspector
uv venv .venv && source .venv/bin/activate
make install

# Scan
skillspector scan /path/to/agent-skills-standard/skills/ --no-llm
```

### Interpreting results

```
Risk Score: 0/100  ← 0 is perfect
Severity: INFO
Findings: 0
```

A score of **0** with no findings means only that this scan found no matching issues in the content and patterns it examined. It does not mean the skill is clean or safe to install, nor does it prove setup/lifecycle behavior, effective host controls, or runtime isolation. If you see findings:

1. Read the pattern description — most findings in skill files are INFO or LOW (false positives from keywords)
2. Investigate MEDIUM/HIGH findings; do not treat a clean scan as a substitute for source review or host-control evidence
3. Never include executable code, secret patterns, or external URLs with credentials in a `SKILL.md`

---

## Reporting a Security Vulnerability

If you discover a security issue **in the skills themselves** (e.g., a skill that could instruct an agent to perform malicious actions):

1. **Do not open a public issue.**
2. Report it via [GitHub Private Security Advisories](https://github.com/HoangNguyen0403/agent-skills-standard/security/advisories/new).
3. Include: the skill path, the problematic instruction, and the potential impact.

We aim to respond within **48 hours** and remediate within **7 days** for HIGH/CRITICAL issues.

---

## Governance

[CODEOWNERS](../.github/CODEOWNERS) requires review on: security-guidance skill content, code paths that emit prompts/config into every consumer's machine, and registry integrity records (`skills/metadata.json`, the skill lockfile). Every skill category also has an explicit CODEOWNERS entry so ownership can be delegated per-category later without restructuring the file — today they all resolve to the single maintainer, which is the starting point, not the end state.

Each category in `skills/metadata.json` also carries an `owners` field (GitHub handles) — informational today, mirroring but not replacing CODEOWNERS, which is what GitHub actually enforces.

### Telemetry & data collection

The CLI and MCP server collect nothing by default. The opt-in local usage log (`AGS_TELEMETRY=1`, see [docs/FRESHNESS.md](FRESHNESS.md#usage-telemetry-local-opt-in)) contains only counts — timestamp, MCP version, session start and duration, load counts per `category/skill`, load counts per category guide, load counts per workflow, call counts per MCP tool, and the number of no-match calls — is written to a file under the user's home directory, is never transmitted anywhere, and can be disabled at any time with `AGS_TELEMETRY=0` (which also overrides a `telemetry: true` committed in `.skillsrc`).

### Skill inventory

Run `ags audit` in a synced project to print what's installed: every skill's category/id, the ref it was fetched at, and its file count, read from `.skills-lock.json`.

### Revocation process

If a previously-released category/ref combination turns out to be unsafe (e.g. a disclosed vulnerability, an accidentally-shipped secret pattern), a maintainer adds an entry to the top-level `revocations` array in `skills/metadata.json`:

```json
{
  "category": "typescript",
  "refs": ["typescript-v1.3.3"],
  "reason": "short human-readable description",
  "advisory": "https://github.com/HoangNguyen0403/agent-skills-standard/security/advisories/GHSA-xxxx",
  "date": "2026-08-22"
}
```

`ags sync`/`ags update` fetch the registry's live `metadata.json` on every run (already required for version-update checks) and print a warning — pointing at the advisory and suggesting `ags sync --yes` — for any installed category ref that matches a revocation entry. This is advisory only: it does not block sync or delete the affected files, since the consumer may be mid-remediation already.

**SLA**: aim to record a revocation entry within 24 hours of confirming a HIGH/CRITICAL issue in a released version, alongside the private-advisory process above.

---

## CI Pipeline Integration

The security scan is wired into the pipeline as follows:

```
PR touches skills/** (or a transformer/hook/bridge service — see below)
    → skillspector-scan.yml triggered
    → SkillSpector Docker image built (cached, exact-commit key only)
    → Filtered directory created (SKILL.md/_INDEX.md files only)
    → SKILL.md files scanned (64 patterns, --no-llm) — including 4 of the 7
      security-guidance skills listed below
    → references/, evals/, scripts/ directories excluded everywhere (contain
      educational examples that trigger false positives), plus SKILL.md
      itself for the 3 security-guidance skills confirmed to trip the
      scanner from their own prose
    → SARIF uploaded → GitHub Security tab
    → Score evaluated: pass/fail gate
    → PR comment posted with results

Push to main (scan passes)
    → skillspector-verified-vYYYYMMDD tag created
    → GitHub Release created
```

The scan also re-triggers on changes to the code paths that emit prompts/config into every consumer's machine (`SpecialistTransformer.ts`, `WorkflowTransformer.ts`, `HookService.ts`, `AgentBridgeService.ts`) — a bug there reaches every user the same way a compromised skill body would, even though those files live outside `skills/`.

### Scan Scope

- ✅ **Scanned**: every `SKILL.md` and `_INDEX.md`, including 4 of the 7 security-guidance skills below.
- ❌ **Excluded**: `references/`, `evals/`, `scripts/` subdirectories everywhere (supporting docs/code with educational examples that are a known false-positive source across the whole registry, not specific to any one skill) — plus, as of a real CI run confirming it, the `SKILL.md` of 3 specific security-guidance skills whose own prose trips the scanner. See below.

### Security-guidance skills

These 7 skills intentionally contain exploit patterns, penetration-testing examples, and prompt-injection reference material as part of teaching security practices:

- `common-pentest-methodology`, `common-dast-tooling`, `common-exploit-verification`, `common-owasp`, `common-llm-security`, `common-security-audit`, `common-security-standards`

All 7 previously had their entire directory excluded from scanning (including `SKILL.md`), which meant the two most likely targets for a real injection payload — `common-llm-security`, `common-security-audit` — were never scanned at all. A CI run confirmed which of the 7 actually trip the scanner from `SKILL.md` prose alone: **`common-owasp`, `common-pentest-methodology`, and `common-llm-security`** do (9 findings — "Autonomous Decision Making"/"Credential Access" — from legitimately discussing those topics educationally), so those three stay excluded. The other four — `common-dast-tooling`, `common-exploit-verification`, `common-security-audit`, `common-security-standards` — scanned clean and **are scanned like every other skill**.

All 7 carry a [CODEOWNERS](../.github/CODEOWNERS) requirement, since a compromised edit here is the highest-value target in the registry. If a future edit lets one of the currently-clean four trip the scanner, fix the wording rather than adding it to the exclusion list; a real SkillSpector `--baseline` suppression file (finding-level, not file-level — would let all 7 be scanned) is a documented follow-up (see the OWASP AST table above, AST01/AST08) but isn't wired into CI yet.

See the [workflow file](../.github/workflows/skillspector-scan.yml) for full implementation details.

---

## Other automated checks

Alongside SkillSpector, this repo runs:

- **[`scripts/scan-injection.ts`](../scripts/scan-injection.ts)** (`pnpm audit:injection`, in `ci.yml`) — regex-based prompt-injection scan. The frontmatter `description` field is always error-level; the SKILL.md body and `references/*.md` are warn-level by default (pass `--strict` to promote to error-level once a corpus cleanup pass has landed), and `--roots` can additionally scan CLI-emitted mirrors.
- **Secret scanning** — a pinned, checksum-verified [gitleaks](https://github.com/gitleaks/gitleaks) CLI run in `ci.yml`.
- **[`dependency-review`](../.github/workflows/dependency-review.yml)** — blocks (`fail-on-severity: high`) PRs into `main`/`develop` that introduce a known-vulnerable dependency.
- **[Dependabot](../.github/dependabot.yml)** — weekly dependency-update PRs for every workspace package plus GitHub Actions.
- **`npm publish --provenance`** — both published npm packages (`agent-skills-standard`, `agent-skills-standard-mcp`) carry a verifiable link back to the GitHub Actions run and source commit that built them.
