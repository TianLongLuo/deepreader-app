# Immersive reading implementation plan

**Goal:** Deliver the approved Apple Books-inspired paper, chrome and interactive curl together.
**Spec:** [Experience contract](../../design/experience.md). Reuse epub.js, no new database or external service.

1. Verify persisted appearance migration, single-page phone/optional desktop spreads, and chapter position while changing typography.
2. Implement one floating chrome owner with Aa and transient navigation; hot zone, safe-area, keyboard and blank tap all address it.
3. Implement cancellable surface motion and a single navigation commit. Never transform source ranges; native vertical scroll and text selection retain control.
4. Connect the isolated layers; test real paginated/vertical reading, mobile, reduced motion, gestures and stale-anchor recovery before release.
