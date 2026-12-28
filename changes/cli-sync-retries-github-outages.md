---
stream: cli
type: fixed
---

`ags sync` no longer fails when GitHub has a short outage: a connection error, a request that does not answer within 30 seconds, or a 500, 502, 503, or 504 reply is tried up to six times with short increasing waits, and a `Retry-After` of up to 30 seconds is respected. A download that stops arriving now ends within 30 seconds instead of hanging the command, while a large file that keeps arriving still finishes. Not-found, permission, and rate-limit replies are not retried, and after the last attempt the command reports the same error as before.
