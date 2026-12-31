---
name: common-web-visual-testing
description: Standardizes visual audits, multi-viewport ergonomics, composited contrast, and behavioral testing for web apps. Use to verify web UI changes, responsive design across viewports, zoom reflow, or conduct comparative audits; separates automated smoke from human visual acceptance.
metadata:
  triggers:
    keywords:
      - web test
      - browser test
      - responsive audit
      - verify web ui
      - cross-browser check
      - web accessibility
      - visual testing
      - zoom reflow
---

# 🌐 Web Visual & Behavioral Testing

## **Priority: P1 (HIGH)**

> [!IMPORTANT]
> **Tier 2 (Methodology)**: Strategy web UI/UX audit, responsive inspection, rendered acceptance.
> **Tier 3 (Domain)**: Responsive, A11y (WCAG), Browser Engine quirk, Multi-viewport Ergonomics.

## 🧪 Testing Mindset: Three Evidence Lanes

Keep functionality, visual quality and model efficacy separate:

1. **Functional smoke**: Automated ARIA/DOM/console/network checks; exercise form/CSRF governance only when scoped. Proves observed behavior, not untested policy or aesthetics.
2. **Human visual acceptance**: Real screenshot/video audits across viewports for hierarchy, type, density, composited surfaces and reachable actions. Only a human maintainer accepts appearance; automation/score cannot. Expert critique != user study.
3. **Model efficacy**: Controlled paired same-state/viewport captures with source identity and loaded guidance. Local fixture refinement is not model efficacy.

## 🔄 Comparative Audit Loop

1. Inventory required outcomes per role; capture populated Before and After states from the same start. Inspect visual clarity, then use controls through start, apply, clear/undo, error, and finish as relevant. Check visible and assistive output, item details, and totals against actual state; after row updates verify logical focus and next Tab, or a useful destination if the control disappears. Replay primary, deferred, and exception/recovery tasks to real end states.
2. Compare regression, CLS and ARIA drift; test keyboard order, visible focus, narrow reflow and genuine browser zoom (NOT RUN if unavailable; viewport resize is not zoom). Label pairs Before/After. Missing evidence or any lost task/discovery path fails regardless of appearance; human acceptance remains separate from functional evidence.

## 📐 Multi-Viewport & Zoom Ergonomics

- **Viewports**: Desktop `1440×900`, tablet `768×1024`, mobile `375×812` are defaults, not mandates. Targets: ≥24×24px (WCAG 2.5.8 AA, spacing/inline exceptions); 44×44px is separate AAA.
- **Rendered screen**: Check primary CTA reachability, clipping and intentional local scrolling (documented 2D exceptions, e.g. tables, allowed). DOM bounds do not prove readable unclipped text.
- **200% desktop zoom**: Text-scaling scenario (WCAG 1.4.4), not full WCAG 1.4.10 320px reflow proof. Use genuine browser zoom; dSF, pageScaleFactor and CSS resizing are not zoom. If unavailable, record `NOT RUN: genuine browser zoom unavailable`.

## 🎨 Rendered Critique & Composited Contrast

- **Critique**: `Observation → Impact (labeled hypothesis) → Smallest Change → Preserve Constraint`. Follow [common-ui-design](../common-ui-design/SKILL.md); don't duplicate color checklists.
- **Composited contrast**: WCAG AA: 4.5:1 text, 3:1 large text/active UI cues. Measure actual gradient/alpha pixels across text spans, not endpoints. Inactive/disabled controls are exempt under WCAG 1.4.3/1.4.11.
- **States**: Check `:hover` and `:focus-visible` (≥2px solid, 3:1 against adjacent background). Automated a11y pass is not complete compliance.

## 📋 Scenario Matrix

| Change | Scenarios |
| :-- | :-- |
| **CSS/Layout** | Multi-Viewport Audit (15) + Hover (3) + CLS |
| **Forms/Input** | Validation Msg (8) + Focus State (6) + Error (5) |
| **Navigation** | URL Sync + Sticky Header + 200% Zoom (16) |
| **Assets/Fonts** | Lazy Load + Icon Check + LCP / Layout Shift |
| **Accessibility** | Tab Order + Composited Contrast (17) + ARIA Diff |
| **Visual Review** | Rendered Acceptance Walkthrough (18) + Diffs |

## 🛡 Browser Origin & Native Form Governance

- **Native form/state changes**: Test login, credentials and payment origin policy in real browsers (standard GET/top-level navigation omits `Origin`). Never waive CORS for `null` origins or bypass CSRF.
- **Populated auth**: Require real-browser DOM evidence for session issuance. Saved auth (`local-auth.json`) and jsdom are for post-login/unit layout only, not full login proof.
- **CSRF**: Never disable middleware, origin checks or cookies in harnesses.

## 🚫 Anti-Patterns

- **Automated aesthetic sign-off**: Tests/AI cannot grant visual acceptance; human acceptance required.
- **Single viewport**: Never verify desktop only; audit mobile (375px) and tablet (768px).
- **Fake zoom**: CSS viewport, dSF or CSS zoom is not genuine browser zoom/reflow.
- **Endpoint contrast**: Never infer gradient/overlay contrast from bare CSS endpoint values.
- **DOM bounds**: Do not treat containment as proof of unclipped readable text.
- **Smoke ≠ efficacy**: Passing smoke/local fixture refinement does not prove model uplift.
- **Synthetic auth**: Header manipulation/DOM mocks do not prove backend auth.
## 📁 Evidence

Before/After pairs live in `.playwright-cli/<session>/` as `<AC|step>-before.png` / `<AC|step>-after.png` plus matching `.aria.txt`. Driver rung and dir go in walkthrough `driver:` / `evidence_dir:` lines. Mask dynamic data via `--mask` or JS (`opacity: 0`). Mock/bypass 3rd-party dependencies.

## 🔗 References

- **Rendered acceptance**: [rendered-acceptance](references/rendered-acceptance.md) — evidence lanes, viewports, zoom, contrast.
- **Scenarios**: [scenarios](references/scenarios.md) — checks 1–18.
- **Design policy / benchmark**: [common-ui-design](../common-ui-design/SKILL.md) (single decision policy); optional measured matched pairs: [usability-benchmark](../common-ui-design/references/usability-benchmark.md). Automation does not prove human preference, native behavior or general quality.
- **playwright-cli**: [skill](../../quality-engineering/quality-engineering-playwright-cli/SKILL.md); [driver ladder](../../quality-engineering/quality-engineering-playwright-cli/references/driver-ladder.md).
- **Diagnostics**: [diagnostic-decoder](references/diagnostic-decoder.md); [DOM vs screenshot](references/dom-snapshot-vs-screenshot.md); [login/data](references/login-and-test-data.md).
