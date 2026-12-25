# Verification kit: <app> (starter)

Starter kit: added by the first user-visible change that found no existing kit. Journeys not listed here are unproven. Project-owned: replace every `<...>` with this project's own commands and facts.

- Owner: `<name or team>`
- Target: `<application, platform>`
- Build basis: `<commit or build identity the kit was written against>`
- Platforms: `<simulator or emulator cell>, never a physical device`
- Auth: `<none | local login emulator, per Test users below>`
- Data and reset: `<seed, reset, cleanup>`
- Instance owner: `<single driver owner; parallel runs need separate ports, profiles, and data>`

## Launch

`<the project's command that starts the app in an isolated environment>`

## Doctor

`<read-only health check: build identity, backend, data store>`

A listening port alone is not readiness; refuse a run that reports the wrong build or uninitialized data.

## Drive

- Journey index: [features](features/README.md)
- Driver: `<driver and the project's command that runs one journey>`

## Evidence

`<evidence location, e.g. artifacts/verification/<app>/<run-id>/>`

Proof survives cleanup. Each result carries the fields in the installed `common-project-verification` skill's User Journey Runs §5.

## Cleanup

`<commands that stop run-owned processes and release their ports; never delete evidence>`

## Test users

- User per run: `<how a fresh user is created for each run and discarded>`
- Sign-up type: `<email and password | emailed link | one-time code | guest>`
- Delivery: `<the local inbox or local endpoint the kit reads; never a real inbox or phone number>`
- Secret names: `<variable names only, never values>`
- Local-only proof before sign-up: `<how it is shown, and where it is recorded>`

## Journeys

- `<features/journey.md>` — `<what the user completes>` — unproven.
- Every other journey: unproven.
