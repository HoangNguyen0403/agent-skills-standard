# Motion Patterns

Use motion only when it clarifies a meaningful state change or preserves orientation. Keep content and controls visible in static rendering; motion never reveals essential information or signals status alone. Prefer small, interruptible transitions; avoid decorative entrances, automatic stagger, and task-obstructing delays. Honor native platform conventions and reduced-motion settings.

**Illustrative save status:** mount an empty status before updates, outside any busy form or ancestor; update its text and `data-state` with the operation's real outcome. If the form needs `aria-busy`, keep this status as a sibling outside it. Never put `aria-busy` on the status or its ancestors. Text stays fully visible at its existing contrast; CSS changes only a separate decorative cue. On confirmed completion, set `data-state="saved"` and text `Saved`; unknown or error states must not say `Saved`.

```html
<p class="save-status" role="status" data-state="saving">Saving</p>
```

```css
.save-status[data-state="saving"]::after { content: ""; display: inline-block; width: .45em; height: .45em; margin-inline-start: .5em; border-radius: 50%; background: currentColor; }
@media (prefers-reduced-motion: no-preference) {
  .save-status[data-state="saving"]::after { animation: save-pulse 650ms ease-in-out; }
  @keyframes save-pulse { 50% { transform: scale(.72); } }
}
```

The CSS-only cue runs once with no delay, then remains a static dot if saving stalls; it is absent on completion. With reduced motion, it is static throughout. Status text and outcome do not depend on JavaScript or animation. Do not add a dependency for simple feedback.
