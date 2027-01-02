Record Accepted, Needs fix, or Failed verdicts from main chats in Paseo.

## How it works

Main chats show a verdict button above the composer. The first verdict in a chat saves on one press. Once a chat has a verdict, you choose whether a new press records a new verdict or fixes your last one, and you can attach an optional reason to a verdict afterwards.

Verdicts are appended to `verdicts.jsonl` in the plugin's data folder on the daemon with owner-only permissions.

## Requirements and limits

Requires Paseo 0.23.0 or newer.

The plugin adds no agent tools, prompts, or instructions, and makes no network requests. Verdicts are not cryptographic proof of authorship because an agent running as the same user could edit the local file.
