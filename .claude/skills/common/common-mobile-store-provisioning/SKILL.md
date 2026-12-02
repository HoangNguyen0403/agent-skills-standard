---
name: common-mobile-store-provisioning
description: 'Provision/reuse iOS and Android store identities and signing resources after read-only inventory, identity binding, point-of-risk confirmation, target/extension checks, and reconciliation. Use for bundle ID registration, provisioning profiles, Android upload keys, Play App Signing, or store setup.'
metadata:
  triggers:
    files: []
    keywords:
      - mobile store provisioning
      - app store provisioning
      - bundle id registration
      - provisioning profile setup
      - android upload key
      - play app signing
      - store app registration
      - mobile app signing setup
---

# Mobile Store Provisioning

## **Priority: P1 (HIGH)**

Default to read-only inventory and a provisioning plan. Any provider mutation is a separate, point-of-risk authorization executed by the authorized owner or an approved tool handoff; release pipelines, uploads, testing, and promotion are downstream. See the [provisioning reference](references/setup.md) for provider API versus console boundaries.

1. **Inventory before create.** Read the current store and signing state before any mutation: Apple team, bundle IDs, App Store Connect app, certificates, provisioning profiles, entitlements, extensions; Google developer account, Play app record, package name, upload key, and Play App Signing state. Reuse a matching existing resource; propose creating only a missing one. Report the source of each observed state and mark unreadable items unknown.

2. **Bind the exact identity.** State the account, team, app, and environment before acting. Stop on any mismatch or unknown state. For any separately authorized mutation, require point-of-risk confirmation for the exact effect immediately before it: account, team, bundle ID or package name, environment, resource, and who receives any credential. Until that authorization, report the plan and hand off the exact effect. Setup approval never authorizes upload, rotation, tester invitation, submission, or release.

3. **Apple.** Registering a bundle ID in the developer account is separate from creating the App Store Connect app listing; confirm both, the team, and the platform. Individual API keys cannot use provisioning endpoints; require a team key with the right role. Reuse an existing certificate/private key and matching provisioning profile instead of issuing new signing material. Prove the selected certificate is included in each target profile and the owner can use the matching private key without exporting or disclosing it. Check the profile's team, bundle ID, distribution type, validity, entitlements, and every target and extension. Profile deletion invalidates that profile; certificate revocation also affects dependent profiles; treat them as distinct actions. No implicit rotation or revocation.

4. **Android.** The Play listing/app record is separate from the upload key and from Play App Signing. Confirm developer account, package name, upload key ownership, and signing enrollment. Generate or import the local upload key separately from console enrollment; standard enrollment is a console action by the authorized human, and only that human accepts legal terms. Compare the local upload certificate's SHA-256 with the upload certificate registered in Play Console, not the app signing certificate. The `appsigning.enrollApp` API is only the self-hosted Cloud KMS exception. New-app enrollment may depend on the first upload; defer that and every upload to release. Play Edits requires a prior uploaded artifact, and commit is mutating, not inventory. No implicit key rotation, reset, or enrollment change.

5. **Handoff and evidence.** Name a supported tool only after verifying it covers the exact operation, account type, and resource state; otherwise give the authorized owner the exact console action. Never disclose, export, print, commit, or paste credentials, keys, or profile contents. Report inventory, identity map, reuse/create decisions, approvals, observed state, ambiguity, and owner handoff. After an ambiguous or pending write, absence from inventory is not proof of failure. Require a terminal authoritative state showing the exact request absent, or documented idempotency for that exact request, plus current point-of-risk approval; otherwise stop.

## Companion Skills

- [Mobile store release](../common-mobile-store-release/SKILL.md): CI wiring, signed artifacts, internal testing, and promotion after provisioning.

## Anti-Patterns

- No create-before-look, parallel duplicate record, or "similar name" reuse.
- No implicit certificate, profile, or upload-key rotation.
- No credential in chat, source, logs, artifacts, or command arguments.
- No upload, release, or tester change inferred from provisioning.
- No blind retry after a timeout, duplicate, or pending request.
- No tool name without verified capability for this exact effect.
