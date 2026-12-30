---
name: common-mobile-ux-core
description: Enforce universal mobile UX principles for touch-first interfaces including touch targets, safe areas, and mobile-specific interaction patterns. Use when building mobile screens, handling touch interactions, or validating safe area compliance.
metadata:
  triggers:
    files:
      - "**/*_page.dart"
      - "**/*_screen.dart"
      - "**/*_view.dart"
      - "**/*.swift"
      - "**/*Activity.kt"
      - "**/*Screen.tsx"
    keywords:
      - mobile
      - responsive
      - SafeArea
      - touch
      - gesture
      - viewport
---

# Mobile UX Core

## **Priority: P0 (CRITICAL)**

## Guidelines

- **Task reachability**: Keep primary and frequent actions visible/reachable. Give less-used options clear, labeled access; never rely on invisible gestures or icon-only guessing.
- **Critical context**: Preserve warnings, status and recovery choices where needed to act safely; do not shrink away needed controls or context.
- **Touch Targets**: Min 44x44pt (iOS) / 48x48dp (Android). Add padding if needed; verify touch targets and spacing on the smallest supported screen.
- **Safe Areas**: Wrap content in `SafeArea`/`WindowInsets`. Avoid notches and home-indicator overlap.
- **Interactions**: Use active states (no hover). Respect native platform conventions; verify focus, pressed, loading, error and disabled states.
- **Typography**: Min 16sp body. Line height 1.5x.
- **Input, back & feedback**: Auto-scroll focused inputs; set suitable `InputType` (email/number) and keyboard `Action`. Preserve back navigation and restore focus/state after dismissal or return. Use short haptics when supported and preferred; test keyboard and accessibility traversal.

## Code Examples

- **Correct**: `IconButton(icon: Icon(Icons.close), padding: EdgeInsets.all(12))`
- **Avoid**: `Icon(Icons.close, size: 16)` (Touch target too small)

## Review Workflow

1. Test smallest interactive targets and spacing on the smallest supported screen.
2. Test content and fixed actions with safe-area/window insets and the keyboard open; confirm no needed control or warning is obscured or removed.
3. Traverse by touch and keyboard/switch or screen reader; verify labeled access, focus order, back behavior, and restored state.
4. Check pressed, loading, error, disabled and recovery states; verify platform conventions separately before calling the screen complete.

## Anti-Patterns

- **No Hover Effects**: Mobile no cursor; use pressed/active states instead
- **No Tiny Targets**: All clickable elements must ≥44pt
- **No Fixed Bottoms**: Always account for Home Indicator and Keyboard safe areas
- **No OS Mixing**: Respect Material (Android) and Cupertino (iOS) conventions separately

## Related Topics

mobile-accessibility | mobile-performance | flutter-design-system | react-native-dls
- **Decision policy**: [common-ui-design](../common-ui-design/SKILL.md) — retain, defer or remove controls by task value.
