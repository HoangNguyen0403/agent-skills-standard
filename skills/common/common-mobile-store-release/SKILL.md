---
name: common-mobile-store-release
description: 'Sets up Android and iOS store CI/CD: maps dev and prod app identities, isolates signing and store credentials, verifies signed artifacts, routes TestFlight and Google Play internal testing, and gates public promotion. Use for mobile store release, mobile CI/CD, Fastlane setup, or TestFlight and Google Play release automation in Flutter, React Native, or native apps.'
metadata:
  triggers:
    files: []
    keywords:
      - mobile store release
      - mobile CI/CD
      - Fastlane setup
      - TestFlight
      - Google Play release
      - Play Store deployment
---

# Mobile Store Release

## **Priority: P1 (HIGH)**

Set up a repo-owned pipeline that can validate builds without store credentials, distribute to approved testers, and promote the exact tested production candidate. Setup does not authorize account changes, uploads, tester invitations, submissions, or publication.

1. **Bind the target.** Inspect the app root, framework, variants, shared schemes and existing CI/signing. Prefer co-installable dev and prod variants with distinct app IDs, store records, and backend configuration. Dev and prod candidates go to internal testing on their own store records. A dev build cannot be promoted into a distinct prod app.
2. **Reuse the delivery adapter, not the build commands.** Keep native build commands and toolchain/dependency pins in the app repo. Normalize outputs to a signed IPA/AAB plus commit, environment, app ID, version/build number and SHA-256. Allocate build numbers per store app without collisions. In the upload job, retrieve the immutable artifact and check its digest, effective identity and signature against the trusted release record immediately before Fastlane. See the [Fastlane setup reference](references/setup.md).
3. **Separate signing from publishing.** Keep PR jobs secret-free. Use trusted refs, environment-scoped credentials and isolated signing stores or access boundaries; read-only signing access does not isolate credentials. Authorized owners provision narrow store roles. If available credentials exceed the authorized app scope, keep upload manual. Never take secret values through chat, source, logs or artifacts. A prod promotion job should not need signing keys.
4. **Gate by real effect.** Confirm app/account, exact build and effective tester audience before any upload; compare every auto-enabled TestFlight group and Play track membership against the approved audience. Stop on drift or unverifiable scope. Do not let dispatch inputs override these targets; serialize mutations per app. A protected approval must bind the exact tested prod build, destination and rollout. If the required CI protection cannot be enforced, keep promotion manual in the console.
5. **Verify stages separately.** Run local/CI checks first. After an authorized upload, observe store processing and install the exact build as an intended tester. Promote only that tested prod build; check review, public availability and rollout separately. An upload receipt is not proof of tester access or a public release.

## Evidence and stop conditions

Report source revision, artifact identity, target and audience, observed CI/processing/install/rollout states, and remaining approvals. If secrets or approvals are missing, finish the secret-free setup and state the exact owner action. If an upload times out or a version already exists, reconcile the store record before any retry. Do not substitute a fresh build for an approved artifact.

## Companion Skills

- [Mobile store provisioning](../common-mobile-store-provisioning/SKILL.md): inventory or provision missing app records and signing resources before wiring CI.
- [Firebase push setup](../common-firebase-push-setup/SKILL.md): configure Firebase projects, app registrations, APNs and sender access only when push is in scope. Release approval does not authorize sending a notification.

## Anti-Patterns

- No broad personal credential to work around missing scoped access.
- No public release inferred from the prod flavor or a successful internal upload.
- No blind retry, cross-app promotion, or rebuild after candidate acceptance.
