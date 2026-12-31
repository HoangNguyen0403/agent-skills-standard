---
name: common-ui-design
description: Guides distinctive, task-led interface design for web and native screens. Use when polishing or reviewing UI/UX, improving visual hierarchy, designing a page, dashboard, mobile screen, form, checkout, or landing page, or when a UI feels generic.
metadata:
  triggers:
    keywords:
    - build a page
    - create a UI component
    - design a dashboard
    - build a dashboard
    - landing page
    - UI for
    - build a UI
    - build UI for
    - build a layout
    - make it look good
    - improve the design
    - improve the UX
    - polish the design
    - simplify the UI
    - simplify this UI
    - simplify the UX
    - simplify this interface
    - simplify our checkout
    - polish the UI
    - UI feels generic
    - visual hierarchy
    - UI/UX
    - UI UX
    - UI-UX
    - UI design
    - UX design
    - UI review
    - UX review
    - review the UI
    - review the UX
    - create interface
    - design screen
    - design a mobile screen
    - redesign our homepage
---
# UI Design Direction

## **Priority: P0 (CRITICAL)**

Design for useful → clear → efficient → beautiful → delightful; never trade an earlier outcome for a later one. Preserve expert density when the work requires it. Inspect the closest working surface, tokens, assets, brand, and settled direction. Keep process internal unless asked or a decision is needed.

## Direction and scope
- Existing UI defaults to polish: preserve information architecture, flows, content, and behavior. Review reports evidence and recommendations; it does not implement.
- Restyle preserves structure and task flow; rethink changes them. Both require explicit human direction and approval before material change. Stay within the brief; do not add unrequested features. Removing a feature requires explicit human scope and approval.
- If direction is open, compare materially different compositions, not recolors; choose by user task and tradeoff within authority. Do not reopen settled choices. No-change is valid when justified.
- Use actual content and supported capabilities. Never invent data, social proof, behavior, or claims. External references are optional when project context suffices; separate mechanisms to borrow from styling.

## Compose for the job
- Inventory each role's required frequent and occasional tasks, exceptions, warnings, help, safety, and recovery. Rank by frequency and consequence: keep frequent work direct; make occasional work quieter but labeled and findable; make rare urgent actions obvious in context. First view serves the next decision and work, not a quota or single-CTA rule.
- Before adding controls or decoration, remove redundant ornament and duplicate wrappers; if removal is out of scope, quiet them. Preserve useful identity, proof, totals, safety, warnings, help, controls, semantics, and secondary paths; simplify competition, not capability. Put limits, cost, and consequences at the decision point.
- Let typography, useful imagery, and composition carry identity before adding interface elements. Ask whether the view would work unchanged after a logo swap; replace filler with a real product cue, decision, or proof. For example, a venue date rail helps visitors compare nights; staff need guest and admission state. In narrow or localized layouts, protect focal content and labels; recompose, do not merely shrink.
- Identify actor, moment, job, first needed fact, next action, success, and recovery. Persuasion/discovery leads with a clear subject, evidence, and truthful action; operation/comparison with scannable work data and controls; completion/recovery with status, retained context, and a safe next step. Put optional detail behind descriptive, findable labels; carry hierarchy and domain language across related views.
- Reuse project tokens and brand. Without a system, define minimal semantic roles for canvas, surface, text, border, focus, and status. Map dark themes independently; support forced colors. Tune rhythm, type, spacing, alignment, crop, and contrast; cover hover, pressed, disabled, loading, and focus. Respect native controls. Load `common-web-visual-testing` for rendered web checks, `common-mobile-visual-testing` and `common-mobile-ux-core` for native layouts/flows, and `common-accessibility` for semantics and assistive technology. See [Illustrative product compositions](references/product-composition.md).

## Craft and verification
- Inspect a real, rendered, populated surface at relevant widths and states. Check what draws attention first and whether primary, occasional, and exception paths are findable. At thumbnail size check focal point; full size check alignment, crop, wrapping, legibility, contrast, names, focus, long/localized content, and reachable actions.
- Actually follow a less-frequent path and recovery through success in the same relevant states; test the real control cycle, not just DOM flags or a final frame. At the affected item/error, show a supported safe next action and retain safe context. Distinguish drafts from verified outcomes; never blind-retry an uncertain operation. Through start, apply, clear/undo, error, and finish as applicable, check visible and assistive output, item details, and totals against actual state; after a row update, keep focus with that item and check the next Tab. If its control disappears, move focus to a logical destination.
- Compare before/after at the same viewport and state. Recheck every inventoried task and exception path. Address the highest-impact in-scope issue with the smallest effective change, then recheck. Stay within approved scope and preserve explicit approvals. Label facts, impact hypotheses, and taste separately: fix defects, explain context tradeoffs, leave taste to human judgment. For measured matched pairs, see [Usability benchmark](references/usability-benchmark.md).
- No rendered inspection means visual quality is not verified. Functional checks, human visual acceptance, and model efficacy are separate; neither an agent nor an automated score supplies human acceptance.
- Preserve composited contrast: normal text ≥4.5:1, large text ≥3:1, non-text cues ≥3:1 on actual pixels, including gradient/alpha regions. Never use color alone for status. Self-host production fonts; no CDN font links. Preserve helper/safety text and keyboard-focus targets.

## Motion
Use brief, meaningful state feedback, not decoration. Keep content visible without animation or JavaScript; motion is interruptible and nonessential, and respects web `prefers-reduced-motion` and native reduced-motion settings. See [Motion Patterns](references/motion.md).

## References
- [Human Direction & Refinement Protocol](references/human-direction.md) — scope, approval, critique, and evidence boundaries.
- [Tone Palette & Font Pairings](references/tones.md) — tokens, contrast, and typography.
- [Motion Patterns](references/motion.md) — state feedback and reduced motion.
