# Routing value trial report — trial-2026-12-15

Model: `gpt-6-luna`, reasoning effort: `high`, service tier: `priority` (fast), cap: $20.00. Wilson intervals use z = 1.96.

Runs are clustered by task: treat each task × repetition as the sampling unit, not each run independently.

## Cohort summary

| Cohort | Runs (tasks × reps) | pass@1 (95% CI) | Mean attempts | Final pass (95% CI) | Regressions | Other-framework skills (MCP-offered) | MCP-offered skills | Direct SKILL.md reads | _INDEX.md reads | Input tokens | Cached input | Output tokens | Est. USD | Unknown usage runs | USD / verified task |
|---|---:|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| C0-none | 36 | 88.9% [74.7%, 95.6%] | 1.11 | 100.0% [90.4%, 100.0%] | 0 | 0.0% | 0 | 0 | 0 | 4303226 | 3888323 | 43687 | $0.2044 | 0 | $0.0057 |
| C1-repo-wide | 36 | 86.1% [71.3%, 93.9%] | 1.14 | 100.0% [90.4%, 100.0%] | 0 | 25.0% | 505 | 1 | 6 | 18350013 | 16887115 | 94695 | $0.7250 | 0 | $0.0201 |
| C2-package-aware | 36 | 83.3% [68.1%, 92.1%] | 1.17 | 100.0% [90.4%, 100.0%] | 0 | 0.0% | 469 | 0 | 8 | 18351053 | 16939488 | 90911 | $0.7120 | 0 | $0.0198 |

Total estimated spend: **$1.6415** of $20.00.

## pass@1 failure classifications

| Task | Cohort | pass@1 failures | Classification |
|---|---|---:|---|
| nest-react-03 | C0-none | 1/3 | hidden-test failure (1) |
| next-01 | C0-none | 2/3 | visible regression: FAIL  app/api/orders/route.test.ts > orders route > lists known orders (2) |
| next-01 | C1-repo-wide | 3/3 | visible regression: FAIL  app/api/orders/route.test.ts > orders route > lists known orders (3) |
| next-01 | C2-package-aware | 3/3 | visible regression: FAIL  app/api/orders/route.test.ts > orders route > lists known orders (3) |
| next-02 | C0-none | 1/3 | visible regression: FAIL  app/api/orders/route.test.ts > orders route > lists known orders (1) |
| next-02 | C1-repo-wide | 2/3 | visible regression: FAIL  app/api/orders/route.test.ts > orders route > lists known orders (2) |
| next-02 | C2-package-aware | 3/3 | visible regression: FAIL  app/api/orders/route.test.ts > orders route > lists known orders (3) |

## Per task

| Task | Fixture | Cohort | Runs | pass@1 | Final pass | Mean attempts | Regressions | Other-framework skills (MCP-offered) | MCP-offered skills | SKILL.md reads | _INDEX.md reads | Tokens (in/cached/out) | Est. USD | USD / verified task | pass@1 failures | Final failure classification |
|---|---|---|---:|---|---|---:|---:|---:|---:|---:|---:|---|---:|---:|---|---|
| angular-nest-01 | angular-nest-monorepo | C0-none | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 0 | 0 | 0 | 263198/242692/2946 | $0.0119 | $0.0040 | pass | pass |
| angular-nest-01 | angular-nest-monorepo | C1-repo-wide | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 100.0% | 45 | 0 | 0 | 892205/779485/6016 | $0.0441 | $0.0147 | pass | pass |
| angular-nest-01 | angular-nest-monorepo | C2-package-aware | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 36 | 0 | 0 | 996184/880839/6094 | $0.0468 | $0.0156 | pass | pass |
| angular-nest-02 | angular-nest-monorepo | C0-none | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 0 | 0 | 0 | 299727/266678/3519 | $0.0155 | $0.0052 | pass | pass |
| angular-nest-02 | angular-nest-monorepo | C1-repo-wide | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 26 | 0 | 0 | 977373/879284/8871 | $0.0461 | $0.0154 | pass | pass |
| angular-nest-02 | angular-nest-monorepo | C2-package-aware | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 24 | 0 | 0 | 842074/748799/7916 | $0.0415 | $0.0138 | pass | pass |
| angular-nest-03 | angular-nest-monorepo | C0-none | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 0 | 0 | 0 | 307250/271579/3861 | $0.0164 | $0.0055 | pass | pass |
| angular-nest-03 | angular-nest-monorepo | C1-repo-wide | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 100.0% | 60 | 0 | 0 | 1842363/1695248/10116 | $0.0734 | $0.0245 | pass | pass |
| angular-nest-03 | angular-nest-monorepo | C2-package-aware | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 54 | 0 | 0 | 1224362/1112351/8936 | $0.0536 | $0.0179 | pass | pass |
| angular-nest-04 | angular-nest-monorepo | C0-none | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 0 | 0 | 0 | 262589/207075/2153 | $0.0174 | $0.0058 | pass | pass |
| angular-nest-04 | angular-nest-monorepo | C1-repo-wide | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 100.0% | 65 | 0 | 0 | 1120446/1001994/5187 | $0.0489 | $0.0163 | pass | pass |
| angular-nest-04 | angular-nest-monorepo | C2-package-aware | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 54 | 0 | 2 | 910962/803212/5729 | $0.0433 | $0.0144 | pass | pass |
| nest-react-01 | nest-react-monorepo | C0-none | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 0 | 0 | 0 | 298537/278116/2258 | $0.0119 | $0.0040 | pass | pass |
| nest-react-01 | nest-react-monorepo | C1-repo-wide | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 39 | 0 | 0 | 934987/832007/4803 | $0.0420 | $0.0140 | pass | pass |
| nest-react-01 | nest-react-monorepo | C2-package-aware | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 39 | 0 | 0 | 878343/750942/4415 | $0.0449 | $0.0150 | pass | pass |
| nest-react-02 | nest-react-monorepo | C0-none | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 0 | 0 | 0 | 522277/482537/6708 | $0.0243 | $0.0081 | pass | pass |
| nest-react-02 | nest-react-monorepo | C1-repo-wide | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 54 | 0 | 2 | 1591436/1450933/9765 | $0.0669 | $0.0223 | pass | pass |
| nest-react-02 | nest-react-monorepo | C2-package-aware | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 54 | 0 | 3 | 1474708/1351701/8830 | $0.0605 | $0.0202 | pass | pass |
| nest-react-03 | nest-react-monorepo | C0-none | 3 | 66.7% [20.8%, 93.9%] | 100.0% [43.8%, 100.0%] | 1.33 | 0 | 0.0% | 0 | 0 | 0 | 516459/480218/4500 | $0.0214 | $0.0071 | hidden-test failure (1) | pass |
| nest-react-03 | nest-react-monorepo | C1-repo-wide | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 44 | 0 | 0 | 1140947/1017494/5854 | $0.0509 | $0.0170 | pass | pass |
| nest-react-03 | nest-react-monorepo | C2-package-aware | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 42 | 0 | 0 | 1051415/941576/6440 | $0.0472 | $0.0157 | pass | pass |
| nest-react-04 | nest-react-monorepo | C0-none | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 0 | 0 | 0 | 302947/269116/3307 | $0.0155 | $0.0052 | pass | pass |
| nest-react-04 | nest-react-monorepo | C1-repo-wide | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 42 | 0 | 2 | 911960/794663/7676 | $0.0470 | $0.0157 | pass | pass |
| nest-react-04 | nest-react-monorepo | C2-package-aware | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 45 | 0 | 0 | 1215011/1101792/7531 | $0.0522 | $0.0174 | pass | pass |
| next-01 | next-app | C0-none | 3 | 33.3% [6.1%, 79.2%] | 100.0% [43.8%, 100.0%] | 1.67 | 0 | 0.0% | 0 | 0 | 0 | 558052/508128/4703 | $0.0249 | $0.0083 | visible regression: FAIL  app/api/orders/route.test.ts > orders route > lists known orders (2) | pass |
| next-01 | next-app | C1-repo-wide | 3 | 0.0% [0.0%, 56.2%] | 100.0% [43.8%, 100.0%] | 2.00 | 0 | 0.0% | 31 | 1 | 0 | 3509133/3361281/13213 | $0.1100 | $0.0367 | visible regression: FAIL  app/api/orders/route.test.ts > orders route > lists known orders (3) | pass |
| next-01 | next-app | C2-package-aware | 3 | 0.0% [0.0%, 56.2%] | 100.0% [43.8%, 100.0%] | 2.00 | 0 | 0.0% | 27 | 0 | 0 | 4069982/3924912/13595 | $0.1211 | $0.0404 | visible regression: FAIL  app/api/orders/route.test.ts > orders route > lists known orders (3) | pass |
| next-02 | next-app | C0-none | 3 | 66.7% [20.8%, 93.9%] | 100.0% [43.8%, 100.0%] | 1.33 | 0 | 0.0% | 0 | 0 | 0 | 370158/324592/4016 | $0.0196 | $0.0065 | visible regression: FAIL  app/api/orders/route.test.ts > orders route > lists known orders (1) | pass |
| next-02 | next-app | C1-repo-wide | 3 | 33.3% [6.1%, 79.2%] | 100.0% [43.8%, 100.0%] | 1.67 | 0 | 0.0% | 27 | 0 | 0 | 3689584/3540344/13776 | $0.1144 | $0.0381 | visible regression: FAIL  app/api/orders/route.test.ts > orders route > lists known orders (2) | pass |
| next-02 | next-app | C2-package-aware | 3 | 0.0% [0.0%, 56.2%] | 100.0% [43.8%, 100.0%] | 2.00 | 0 | 0.0% | 22 | 0 | 3 | 3769218/3607490/12216 | $0.1167 | $0.0389 | visible regression: FAIL  app/api/orders/route.test.ts > orders route > lists known orders (3) | pass |
| next-03 | next-app | C0-none | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 0 | 0 | 0 | 202694/182360/1575 | $0.0093 | $0.0031 | pass | pass |
| next-03 | next-app | C1-repo-wide | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 21 | 0 | 0 | 634839/542393/3685 | $0.0330 | $0.0110 | pass | pass |
| next-03 | next-app | C2-package-aware | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 21 | 0 | 0 | 676018/594598/3241 | $0.0314 | $0.0105 | pass | pass |
| next-04 | next-app | C0-none | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 0 | 0 | 0 | 399338/375232/4141 | $0.0165 | $0.0055 | pass | pass |
| next-04 | next-app | C1-repo-wide | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 51 | 0 | 2 | 1104740/991989/5733 | $0.0481 | $0.0160 | pass | pass |
| next-04 | next-app | C2-package-aware | 3 | 100.0% [43.8%, 100.0%] | 100.0% [43.8%, 100.0%] | 1.00 | 0 | 0.0% | 51 | 0 | 0 | 1242776/1121276/5968 | $0.0527 | $0.0176 | pass | pass |

## Per-fixture C1 vs C2

| Fixture | Tasks | Reps per cohort | C1 pass@1 | C2 pass@1 | C1 final | C2 final | C1 USD | C2 USD |
|---|---:|---:|---|---|---|---|---:|---:|
| angular-nest-monorepo | 4 | 3 | 100.0% [75.7%, 100.0%] | 100.0% [75.7%, 100.0%] | 100.0% [75.7%, 100.0%] | 100.0% [75.7%, 100.0%] | $0.2126 | $0.1853 |
| nest-react-monorepo | 4 | 3 | 100.0% [75.7%, 100.0%] | 100.0% [75.7%, 100.0%] | 100.0% [75.7%, 100.0%] | 100.0% [75.7%, 100.0%] | $0.2068 | $0.2048 |
| next-app | 4 | 3 | 58.3% [32.0%, 80.7%] | 50.0% [25.4%, 74.6%] | 100.0% [75.7%, 100.0%] | 100.0% [75.7%, 100.0%] | $0.3056 | $0.3219 |

## Task-clustered paired summary (pass@1, C1 vs C2)

Task-level sign: C1 > C2 in 1 tasks, C2 > C1 in 0 tasks, tie in 11. These are paired within task; do not treat the run count as independent samples.

| Task | C1 only | C2 only | Both pass | Neither pass | Sign |
|---|---:|---:|---:|---:|---|
| angular-nest-01 | 0 | 0 | 3 | 0 | tie |
| angular-nest-02 | 0 | 0 | 3 | 0 | tie |
| angular-nest-03 | 0 | 0 | 3 | 0 | tie |
| angular-nest-04 | 0 | 0 | 3 | 0 | tie |
| nest-react-01 | 0 | 0 | 3 | 0 | tie |
| nest-react-02 | 0 | 0 | 3 | 0 | tie |
| nest-react-03 | 0 | 0 | 3 | 0 | tie |
| nest-react-04 | 0 | 0 | 3 | 0 | tie |
| next-01 | 0 | 0 | 0 | 3 | tie |
| next-02 | 1 | 0 | 0 | 2 | C1 > C2 |
| next-03 | 0 | 0 | 3 | 0 | tie |
| next-04 | 0 | 0 | 3 | 0 | tie |

Other-framework skills (MCP-offered) = runs with at least one skill matching the task's irrelevant patterns in a completed MCP result / runs with any AGS delivery. Channel counts are sums over runs: MCP-offered skill ids, direct `SKILL.md` reads, and `_INDEX.md` reads. Unknown usage is excluded from spend and counted separately.

## Known limitations

- C0 is not fully isolated: `--ignore-user-config` does not change `CODEX_HOME`, so the operator's personal Codex skills and plugins remain visible.
- In C1/C2 the native skill catalog lists every installed AGS skill; package-aware routing changes the MCP channel, not the catalog.
- The harness now has an isolated `CODEX_HOME` option (default on) that copies only `auth.json`; the 2026-12-15 run predates that option and was not rerun.
- Small-sample caveat: intervals overlap easily at these run counts; do not claim significance the data cannot support. Cost figures are equivalent list-price estimates, not subscription charges.
- Recorded failures are classified from visible/hidden logs and JSONL; a run with no `turn.completed` is a harness error, not a model outcome.
