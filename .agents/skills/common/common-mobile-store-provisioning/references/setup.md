# Mobile store provisioning reference

Use this reference after determining that a store identity or signing resource is missing. Inventory and planning are the default. Every mutation needs separate authorization plus the inventory evidence, identity binding, and point-of-risk confirmation defined in the skill.

## Identity ledger

Record these fields before comparing candidates. One row per app/environment.

| Field | Required value |
|---|---|
| Store | Apple Developer / App Store Connect or Google Play |
| Account / organization | Exact owning account, not a display name or URL |
| Team | Apple team ID, or Google developer account identity |
| App identifier | iOS bundle ID or Android package name |
| Environment | dev, staging, or prod |
| Store record | App Store Connect app or Play listing, including its own identifier |
| Signing resource | Certificate/profile or upload key/keystore, with owner |
| Evidence | Source and observation time for each current state |
| Approval | Point-of-risk approval reference for the exact mutation |

## Read-only inventory

Collect current state without creating, repairing, or revoking anything.

- **Apple:** team and role, registered bundle IDs, App Store Connect app listing, distribution certificates and expiry, provisioning profiles and their certificate IDs, capabilities/entitlements, and every target and extension bundle ID.
- **Google:** developer account and access, Play app record, package name, upload key alias and keystore ownership, the upload certificate's SHA-256 fingerprint, Play App Signing enrollment, and the Google-held app signing key state.
- Record `present`, `missing`, or `unknown` per item. An unreadable or inaccessible item is `unknown`, never absent.

## Reuse and create decisions

| Observed state | Action |
|---|---|
| One matching, healthy resource | Reuse it; record the match evidence |
| Resource exists for a different team, app, environment, or target | Stop; do not reuse or create a replacement without reconciliation |
| Multiple plausible records | Stop and reconcile ownership; do not pick by name similarity |
| Existing resource unhealthy, expired, or revoked | Stop; propose repair or replacement with its own approval |
| Missing resource with exact approved scope | Propose that resource; create only under separate authorization |
| Partial create, timeout, or pending request | Re-read authoritative state; absence alone is not failure. Retry only after terminal state shows the exact request absent, or documented idempotency covers that exact request, plus current point-of-risk approval |
| State unreadable | Stop; owner checks the console and returns evidence |

## Apple checks

- A bundle ID registration is an identifier in the developer account. The App Store Connect app listing is a separate record; neither proves the other exists.
- Confirm team, platform, identifier, and capabilities before registering. A near-identical identifier for another team or environment is a different app.
- Reuse an existing distribution certificate/private key and a profile that matches the target. Do not issue new signing material merely to simplify setup.
- Enumerate the certificate IDs in each target profile and prove the selected certificate appears in the profile for that target. Confirm the owner who will sign holds the matching private key and can use it without exporting or revealing it; never request or display key material.
- Check the provisioning profile's team, bundle ID, distribution type, validity, and entitlements. Confirm every target and extension has its own identifier and profile coverage; a main-app profile does not cover an extension, widget, watch app, or notification service.
- Treat profile deletion and certificate revocation as distinct: deleting a profile invalidates that profile only, while revoking a certificate also breaks dependent profiles. Inventory dependents and scope the exact effect before either action.
- An App Store Connect API key authenticates automation; it is not a signing certificate. Individual API keys cannot use provisioning endpoints, so require a team key with the correct role. Creating the App Store Connect app record is a web-console owner action; do not infer an API create-app operation.

## Google checks

- The Play listing/app record is separate from the upload key and from Play App Signing enrollment. Confirm all three.
- Confirm developer account access, package name, upload key alias, keystore ownership, and whether Play App Signing is enrolled.
- Reuse the registered upload key. Compare the local upload certificate's SHA-256 fingerprint with the upload certificate registered in Play Console, not the Google-held app signing certificate; the latter signs delivered APKs and does not identify the local upload key.
- Generate or import the local upload key separately from console enrollment. Standard Play App Signing enrollment is a console action by the authorized human; the `appsigning.enrollApp` API is the self-hosted Cloud KMS exception, not the standard path.
- The Play Console create-app flow includes Developer Program Policy and US export declarations plus Play App Signing terms. Only an authorized human accepts those legal terms. New apps are enrolled in Play App Signing, and enrollment or key choice can depend on the first upload; defer that step and every upload to release.
- Play Developer API Edits requires an existing app with at least one APK uploaded through Play Console; committing an edit is a mutation, not read-only inventory. Do not use Edits to inspect provisioning state or to satisfy a missing first-upload prerequisite.
- Do not rotate or reset the upload key, change signing enrollment, or replace the app signing key without an explicit, separately approved effect.
- Keep the authorized recovery copy with its owner. Never copy a keystore, alias password, or key password into source, tickets, logs, or chat.

## Provider API versus console boundaries

Classify the operation before naming any tool. Use only operations explicitly documented for that API surface; otherwise hand off the console action. These boundaries describe capability, not permission: the operator still needs the exact role, key, and point-of-risk approval.

| Operation | Documented surface | Boundary |
|---|---|---|
| Apple identifier registration and capabilities | App Store Connect API [Bundle IDs](https://developer.apple.com/documentation/appstoreconnectapi/bundle-ids); console [Register an App ID](https://developer.apple.com/help/account/identifiers/register-an-app-id) | Use only documented Bundle ID operations with a team key; individual keys cannot use provisioning endpoints. Confirm team, platform, and capability scope |
| Apple certificate revocation vs profile deletion | App Store Connect API [Certificates](https://developer.apple.com/documentation/appstoreconnectapi/certificates) and [Profiles](https://developer.apple.com/documentation/appstoreconnectapi/profiles) | Use only documented endpoints; prove selected certificate membership per target profile; profile delete and certificate revoke are distinct effects |
| Apple app record creation | App Store Connect Help [Add a new app](https://developer.apple.com/help/app-store-connect/create-an-app-record/add-a-new-app/) | App Store Connect web-console owner action; do not infer an API create-app operation |
| Apple API access | App Store Connect Help [App Store Connect API](https://developer.apple.com/help/app-store-connect/get-started/app-store-connect-api); [key types](https://developer.apple.com/documentation/appstoreconnectapi/creating-api-keys-for-app-store-connect-api) | Verify key type, role, and access; individual keys cannot use provisioning endpoints |
| Android existing-app publishing and edit operations | [Google Play Developer API](https://developers.google.com/android-publisher); [Edits](https://developers.google.com/android-publisher/edits) | Edits requires an existing app with at least one uploaded artifact; commit mutates live state and is not read-only inventory |
| Android new app record | Play Console Help [Create and set up your app](https://support.google.com/googleplay/android-developer/answer/9859152) | Console flow includes policy/export declarations and Play App Signing terms; legal acceptance is the authorized human's. New-app enrollment may depend on the first upload, so defer to release |
| Android Play App Signing enrollment or upload-key registration | Play Console Help [Use Play App Signing](https://support.google.com/googleplay/android-developer/answer/9842756); self-hosted [enrollApp](https://developers.google.com/android-publisher/api-ref/rest/v3/appsigning/enrollApp) | Standard enrollment is console-only. Local upload-key generation is separate; `enrollApp` is only the self-hosted Cloud KMS exception. Compare upload-certificate SHA-256, not app signing certificate |

Name a supported tool only when current official documentation and the observed account/resource state verify that it covers the exact operation. State the verification evidence in the report. When capability, account scope, or resource state is unverified, hand off the exact console action to the authorized owner instead of improvising a command or API call.

## Point-of-risk confirmation

Before each mutation, present and confirm:

- Store, account, team, and developer account.
- Bundle ID or package name, environment, and store record.
- Exact resource and effect: create, reuse, register, enroll, or change.
- Credential holder and recipient, including how it is transferred.
- Evidence already observed and what remains unknown.
- Reversibility and the explicit non-effects: no upload, tester change, submission, rotation, or release.

An approval tied to a launch plan, CI setup, or a prior resource does not authorize a different exact effect.

## Ambiguous results

For timeouts, duplicate candidates, partial creates, and pending requests:

1. Re-read authoritative store and signing state until it reaches terminal state or is explicitly pending.
2. Record the observed state and its source.
3. If the effect is visible, reconcile it and do not repeat it.
4. Absence from inventory is not proof of failure. Retry only when terminal authoritative state shows the exact request absent, or the endpoint documents idempotency for that exact request.
5. Require current point-of-risk approval before any retry. Otherwise stop and hand off the exact check to the owner.
6. Never "fix" ambiguity with a new name, new key, or rotation.

## Owner handoff

Return a compact handoff: the exact console and account, the app identity and environment, the action requested, why automation is unsupported or unverified, the evidence the owner must return, and the stop condition. Do not bundle uploads, tester invitations, submissions, or release changes into provisioning work.

## Non-goals

- CI/CD wiring, signed artifact verification, internal testing, promotion, and publication belong to `common-mobile-store-release`.
- Listing metadata, screenshots, pricing, and review submission are separate changes.
- Secret creation, export, or disclosure outside the authorized owner's approved flow is never part of inventory or handoff.
