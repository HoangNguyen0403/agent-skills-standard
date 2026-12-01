# Firebase and APNs setup reference

Generic procedure for one mobile app. Project IDs, FIDs, and key IDs below are placeholders; every environment fills its own values.

## 1. Inventory

Record what already exists before proposing any registration:

| Asset | Where to look |
|---|---|
| Firebase project | `firebase projects:list`; console inventory owned by the app team |
| App registrations | `firebase apps:list --project <project-id>`; Android package and iOS bundle per registration |
| Cloud Messaging API | `gcloud services list --enabled --project <project-id> --filter="config.name=fcm.googleapis.com"`; sender project too, if one is used |
| Client config | repo files `google-services.json`, `GoogleService-Info.plist`, generated Firebase options; these reveal the configured project and the actual runtime options |
| Sender identity | CI secret names, `GOOGLE_APPLICATION_CREDENTIALS`, `gcloud iam service-accounts list --project <project-id>` |
| APNs material | Apple Developer Keys page; Firebase console iOS app configuration; secret store entries |
| Push code | existing send paths, token registration handlers, legacy server keys |

Also check for legacy server keys or FCM legacy endpoints. They are retired; do not reuse them as a shortcut.

## 2. Per-environment record

Commit non-secret values in the app repo's existing configuration; keep secrets only in the environment's secret store.

| Field | dev | prod |
|---|---|---|
| Firebase project ID / number | | |
| Cloud Messaging API enabled (target, sender) | | |
| Registered app ID (Android application ID / iOS bundle ID) | | |
| iOS signing team and artifact `aps-environment` | | |
| Effective runtime Firebase options source | | |
| Sender principal and verified effective permission | | |
| APNs key ID / team ID / allowed topics / actual environment | | n/a for Android-only |
| CI secret names (no values) | | |
| Permitted send scope during setup | single test device | none |

## 3. Verify identity from the signed artifact

```bash
# Android: effective package from the built artifact
bundletool dump manifest --bundle app-dev.aab | grep -m1 package
apkanalyzer manifest application-id app-dev.apk

# Select the Google Services client by built package, never by list index
jq -r --arg pkg "$APP_ID" \
  '.client[] | select(.client_info.android_client_info.package_name == $pkg)
   | .client_info.mobilesdk_app_id' google-services.json
jq -r '.project_info.project_id' google-services.json
```

Confirm the effective Firebase options in the built app or its generated configuration resolve to the same project and app ID. A JSON file in the repo is not proof of what the installed build uses. An Android-only setup ends here for APNs: record no APNs credential.

```bash
# iOS: inspect the extracted signed IPA, not a repository guess
# Use an isolated private workspace; cleanup is limited to this invocation's directory.
umask 077
work="$(mktemp -d "${TMPDIR:-/tmp}/firebase-ipa.XXXXXX")" || exit 1
trap 'rm -rf -- "$work"' EXIT
unzip -q app-dev.ipa -d "$work/ipa"
app="$work/ipa/Payload/<App>.app"
plutil -extract CFBundleIdentifier raw "$app/Info.plist"
codesign -dv --verbose=4 "$app" 2>&1 | grep -E 'TeamIdentifier|Authority'
codesign -d --entitlements :- "$app" > "$work/entitlements.plist"
plutil -extract aps-environment raw "$work/entitlements.plist"

```

Read the APNs environment from the signed artifact's entitlement and record the signing team. A TestFlight or otherwise production-signed build can use production APNs while the Firebase project is the dev project; the configured APNs key environment must cover the artifact, not the project label.

Stop on any of these mismatches instead of registering a second app to paper over them:

- Artifact package/bundle differs from the proposed registration.
- The matching Google Services client or effective runtime options point at another project.
- Signing team differs from the authorized team.
- The artifact's `aps-environment` or topics are not covered by the configured APNs key.
- The APNs key's allowed topics do not include the artifact bundle ID (topic-specific keys can cover more than one topic).

## 4. APNs credential handoff

Owner-side steps, performed by the authorized account holder, each behind its own exact-effect approval:

1. Reuse an existing key only inside its verified environment and topic scope. Provision a new key only when none exists or the existing one is invalid or broader than the approved app and environment; prefer the narrowest scope the account offers.
2. Upload the key directly in the exact Firebase project's iOS app configuration (Cloud Messaging settings), selecting the intended development or production key. Verify which app registrations that configuration applies to; stop if it reaches apps outside the authorization.
3. Record the Key ID, Team ID, allowed topics, and actual environment. The `.p8` never enters build, release, or sender CI. Do not place it in chat, tickets, commit history, build logs, or artifacts; an approved secret-channel escrow copy is the only stored exception.

Constraints to state explicitly:

- APNs key scope varies: older keys can authenticate sends to all topics and both environments in the team; environment-scoped keys are limited to development or production; topic-specific keys can cover several topics ([Apple, February 2025](https://developer.apple.com/news/?id=wy4tb0uo)). Use only the recorded scope and never describe a key as broader or narrower than it is.
- Use distinct APNs credentials and trust for dev and prod even when a legacy key would technically authorize both; sharing one key couples revocation, audience, and evidence across environments.
- The Firebase console configuration and the server's Google credential are separate; the owner handles both.
- Revocation is an owner action when exposure is suspected or a key is retired. Do not imply routine key creation or rotation.

## 5. Project-scoped sender access

Use a dedicated service account principal per environment. Enabling the API and each IAM write need exact-effect approval naming the project and principal.

```bash
# Approval target: Cloud Messaging API in this exact project
gcloud services enable fcm.googleapis.com --project <project-id>

# Least privilege: only message creation on the target project
gcloud iam roles create fcmSenderOnly --project <project-id> \
  --permissions cloudmessaging.messages.create

gcloud projects add-iam-policy-binding <project-id> \
  --member "serviceAccount:<sender>@<project-id>.iam.gserviceaccount.com" \
  --role "projects/<project-id>/roles/fcmSenderOnly"

# Effective access, including inherited grants and group membership
gcloud policy-troubleshoot iam //cloudresourcemanager.googleapis.com/projects/<project-id> \
  --permission=cloudmessaging.messages.create \
  --principal-email=<sender>@<project-id>.iam.gserviceaccount.com
```

- A direct policy listing is not effective access. Only proceed when the troubleshooter shows the intended permission is effectively allowed and the effective access does not come from a broader role.
- Broad roles (owner, editor, `roles/firebase.admin`), topic administration, and notification-admin roles are out of scope for this setup; do not use them as a fallback.
- If a sender project is used, enable the API there, grant the role on the target project only, and initialize the SDK with the target project ID; never redirect to an unapproved project.
- Prefer workload identity federation over static keys for CI. When a static key is unavoidable, store it in the secret manager scoped to the environment.

## 6. Gated single-device send

Approval card content: environment and exact project ID, one current installation target (FID or registration-token fingerprint), the installed build, payload, and message count (one). Anything broader needs a new approval.

Illustrative HTTP v1 request (placeholders, not a project record):

```http
POST https://fcm.googleapis.com/v1/projects/<dev-project-id>/messages:send
Authorization: Bearer <short-lived-token>
Content-Type: application/json

{
  "validate_only": true,
  "message": {
    "fid": "<current-test-installation-fid>",
    "notification": { "title": "Smoke test", "body": "Single-device check" },
    "data": { "correlation_id": "<approval-scoped-id>" }
  }
}
```

`validate_only` checks request shape and credentials but delivers nothing and grants no send authority. Immediately before the separately approved live send, recheck the project, installed build, current installation, and payload; then remove the flag from that same single-target request. Do not switch target, add `topic`/`condition`, or change project IDs between validation and send.

Evidence states, kept separate:

| Observation | Meaning |
|---|---|
| `validate_only` success | Request accepted for validation only; no delivery, no send approval |
| `{"name":"projects/<id>/messages/<message-id>"}` | Provider accepted the live send; delivery is not established |
| Notification seen on the exact installation, correlated by payload ID | Observed delivery for that message and build |
| No device observation | FCM accepted the live send but delivery is unconfirmed |
| Unknown dispatch (timeout, crash after request) | Unknown; do not replay |
| Aggregated metrics | Not per-message or per-device proof |

When FCM accepted the original message but the exact installation has no observed receipt, reconcile evidence for that original message and device before considering a separately approved retry. Fresh approval alone does not authorize replay. If reconciliation cannot establish the original message's outcome, leave delivery unconfirmed and do not retry.

## 7. Delegated client work

Token registration, permission prompts, foreground/background handlers, and notification UI belong to the platform skills:

- [Flutter notifications](../../../flutter/flutter-notifications/SKILL.md)
- [React Native notifications](../../../react-native/react-native-notifications/SKILL.md)
- [Android notifications](../../../android/android-notifications/SKILL.md)
- [iOS notifications](../../../ios/ios-notifications/SKILL.md)

Store distribution and release promotion remain with [Mobile store release](../../common-mobile-store-release/SKILL.md); setup approval never authorizes a release or a send.

## Provider references

- Firebase: [FCM iOS setup and APNs key upload](https://firebase.google.com/docs/cloud-messaging/ios/get-started), [FCM send with Admin SDK](https://firebase.google.com/docs/cloud-messaging/send/admin-sdk), [FCM HTTP v1 REST API](https://firebase.google.com/docs/reference/fcm/rest), [HTTP v1 send method](https://firebase.google.com/docs/reference/fcm/rest/v1/projects.messages/send), [FCM IAM roles](https://cloud.google.com/iam/docs/roles-permissions/firebasecloudmessaging).
- Apple: [Token-based APNs connection](https://developer.apple.com/documentation/usernotifications/establishing-a-token-based-connection-to-apns), [APNs key scope options](https://developer.apple.com/news/?id=wy4tb0uo), [Create an APNs key](https://developer.apple.com/help/account/keys/create-a-private-key).
- Google Cloud: [Effective access troubleshooting](https://cloud.google.com/iam/docs/troubleshoot-policies), [Custom roles](https://cloud.google.com/iam/docs/creating-custom-roles), [Service accounts](https://cloud.google.com/iam/docs/service-accounts-create), [Enable services](https://cloud.google.com/sdk/gcloud/reference/services/enable).
