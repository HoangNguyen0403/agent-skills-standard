# Mobile store release setup reference

## Per-app configuration

Commit nonsecret values in the target repo's existing configuration; map these fields to fixed CI environment variables. Keep one record per environment, not one fork of the pipeline per app.

| Field | Configure per app/environment |
|---|---|
| Identity | iOS bundle ID and team; Android package name; display name, backend URL, and service config for the variant |
| Build adapter | App root; shared iOS scheme/workspace/configuration; Gradle module and release variant; pinned toolchains; build command and output location per platform |
| Testing | Internal TestFlight group and Play `internal` track on that environment's own records; approved audience in each console |
| Production | Protected tag/ref and release environment; exact approved prod build numbers, Apple release mode and Play rollout strategy |

The app still owns its native configuration: provision entitlements for each iOS target/extension, and configure Android signing, provider/deep-link IDs, and variant resources against the effective `applicationId`. Verify the configured backend on the built app; a different icon or app ID alone does not isolate data. For a new app, initialize native targets with the chosen framework first. Do not re-scaffold an existing app.

| Stack | Android build adapter | iOS build adapter |
|---|---|---|
| Flutter | `flutter build appbundle --flavor "$APP_ENV" --build-name "$APP_VERSION" --build-number "$BUILD_NUMBER"` | `flutter build ipa --flavor "$APP_ENV" --build-name "$APP_VERSION" --build-number "$BUILD_NUMBER" --export-options-plist "$EXPORT_OPTIONS_PLIST"` after signing setup |
| React Native or native | Run `./gradlew` from the Gradle root with the configured bundle task (e.g. `:app:bundleDevRelease`); write version name/code through the repo's existing Gradle configuration | From the configured project/workspace, archive the shared scheme and export via Fastlane `build_app` or `xcodebuild`; set marketing/build version via the repo's existing settings |

Commands assume the app already defines its variants/schemes. Prefer the repo's declared Flutter version, Xcode, JDK, Gradle wrapper and dependency lockfiles. Use macOS for iOS; use Linux for Android unless the repo requires macOS. Check the effective Android package and version code with `bundletool dump manifest`, and the effective iOS bundle ID and versions in the IPA's app `Info.plist`; check the signature and signing identity against the prepared signing configuration. Allocate build IDs centrally per app so retries and concurrent workflows cannot collide; on retry reuse the existing artifact and reconcile the store record before re-uploading.

## One-time console setup and credential handoff

| Platform | Authorized owner setup | CI secret inputs |
|---|---|---|
| Apple upload | Register bundle IDs and App Store Connect records; configure intended internal groups and eligible testers. Request API access, then use a role and key type compatible with the exact Fastlane operations; team keys span all apps in the team, so prefer app-scoped individual access where supported. | `ASC_KEY_P8_BASE64` (base64 of `.p8`, not encryption); `ASC_KEY_ID` and, for a team key, `ASC_ISSUER_ID` identify the key |
| iOS signing | Bootstrap App Store distribution certificate/private key and matching provisioning profiles, including extensions. If using `match`, use an approved private encrypted signing store with CI read-only credentials and `readonly: true`. | Signing-store read credentials and `MATCH_PASSWORD` for match Git storage, or scoped `.p12`/password and profiles imported into an ephemeral keychain |
| Android signing | Enable Play App Signing and register the upload key. Keep an authorized recovery copy outside CI. | `ANDROID_UPLOAD_KEYSTORE_BASE64`, `ANDROID_UPLOAD_STORE_PASSWORD`, `ANDROID_UPLOAD_KEY_PASSWORD`; `ANDROID_UPLOAD_KEY_ALIAS` may be a CI variable |
| Google upload | Create app records, enable Android Publisher API, grant the service account access in Play Console only to the intended app and permitted tracks/operations. Bootstrap the first build manually if required by Fastlane or Play; set internal testers and review account-specific production access requirements. | `PLAY_SERVICE_ACCOUNT_JSON` for the example below, or an approved keyless/token-based adapter supported by the pinned uploader |

Scope `dev`, `prod-candidate`, and `prod-release` permissions independently wherever the store allows. Separate signing from release jobs: the latter can select a previously uploaded build and need not receive signing keys. Never use `secrets: inherit` across reusable workflow boundaries; the job that declares the deployment environment should read its environment secrets. Do not pass secret values as shell arguments or enable shell tracing. Materialize signing files only on trusted ephemeral runners with restrictive permissions; remove them on exit and exclude them from caches and artifacts. Store authentication/agreements or permissions that require owner action stay manual and separately authorized.

Read-only `match` prevents writes, not access to other signing material. Give dev runners neither read access nor decryption credentials for prod signing assets; use separate repositories or independently scoped storage and decryption controls. For uploads limited to one app, do not give CI a team-wide Apple key if the team includes apps outside that scope. Use a compatible app-limited identity or keep the upload manual.

## Fastlane upload adapter (illustrative)

In an adopting repo, pin Ruby and Fastlane in a `Gemfile`/`Gemfile.lock`. Run from the directory containing `fastlane/Fastfile`. These lanes consume absolute paths to decoded, verified build artifacts from the credentialed upload job's private workspace; build adapters do not supply arbitrary paths via dispatch. `APPLE_BUNDLE_ID` and `ANDROID_PACKAGE_NAME` come from trusted CI configuration. Never run the lanes as a local smoke test: both mutate store state.

```ruby
platform :ios do
  lane :upload_candidate do
    key = app_store_connect_api_key(key_id: ENV.fetch("ASC_KEY_ID"),
      issuer_id: ENV["ASC_ISSUER_ID"], key_content: ENV.fetch("ASC_KEY_P8_BASE64"),
      is_key_content_base64: true)
    upload_to_testflight(api_key: key, ipa: ENV.fetch("IPA_PATH"),
      app_identifier: ENV.fetch("APPLE_BUNDLE_ID"), skip_submission: true,
      skip_waiting_for_build_processing: true)
  end
end
```

```ruby
platform :android do
  lane :upload_candidate do
    upload_to_play_store(json_key_data: ENV.fetch("PLAY_SERVICE_ACCOUNT_JSON"),
      aab: ENV.fetch("AAB_PATH"), package_name: ENV.fetch("ANDROID_PACKAGE_NAME"),
      track: "internal", release_status: "completed", skip_upload_metadata: true,
      skip_upload_images: true, skip_upload_screenshots: true,
      skip_upload_changelogs: true)
  end
end
```

Use `bundle exec fastlane ios upload_candidate` or `bundle exec fastlane android upload_candidate` only in the approved distribution jobs. Before upload, reconcile the approved tester audience with the effective membership of all auto-enabled TestFlight groups or the Play internal track's tester lists and groups. Stop on drift or unknown membership. Play `completed` makes the release eligible for that internal track. TestFlight automatic distribution can occur regardless of `skip_submission`; without auto-distribution, assign the processed build manually only to the approved group. Verify export compliance and tester opt-in/install as applicable. External TestFlight audience and Beta App Review are separate choices. Export the prod candidate as eligible for App Store distribution, not TestFlight Internal Only.

## CI wiring and production promotion

1. Keep PR CI secret-free and read-only. On protected refs, retain signed binaries with restricted access. In the credentialed upload job, fetch the immutable artifact by ID and check its SHA-256, signature and effective app ID/version/build number against the trusted release record immediately before invoking Fastlane. Upload that same file from the isolated job; do not accept a mutable `latest` artifact or dispatch-provided path. Set a timeout and serialize store mutation jobs per app; do not cancel an in-flight mutation. Pin shared workflow revisions and keep build adapters in app repos.
2. Require reviewer approval for the exact prod candidate, destination and rollout plan. In GitHub Actions use protected environments, allowed refs, prevent self-review, and disallow bypass where supported. Verify the plan/repo actually supports the required controls; otherwise the approved owner submits/promotes in the console. Do not hand production credentials to an unprotected fallback job.
3. **iOS:** Select the **same processed prod build** for the App Store version; submit to App Review and use manual release by default. **Android:** Promote the **same prod version code** from internal to production; use an approved staged rollout when eligible (do not assume first releases support it). Use the consoles by default for production; automate with separate protected lanes only after their approval and review behavior is established. Check store metadata/compliance, review status, release state and intended availability explicitly.
4. On a bad rollout, halt Play staged rollout or pause Apple's phased release where available and coordinate a forward fix with a new build. Do not assume you can downgrade devices or undo a store release. Document who can pause, what was observed and who owns the next check.

## Provider references

- Apple: [API access](https://developer.apple.com/help/app-store-connect/get-started/app-store-connect-api), [internal TestFlight testing](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers).
- Google: [Android Publisher API setup](https://developers.google.com/android-publisher/getting_started), [Play App Signing](https://support.google.com/googleplay/android-developer/answer/9842756).
- Fastlane: [Apple API keys](https://docs.fastlane.tools/app-store-connect-api/), [match](https://docs.fastlane.tools/actions/match/), [TestFlight](https://docs.fastlane.tools/actions/upload_to_testflight/), [Play upload and promotion](https://docs.fastlane.tools/actions/upload_to_play_store/).
- GitHub: [Deployment environments and protection availability](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments), [Reusable workflows](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows).
