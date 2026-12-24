# Visual direction

The tokens live in `src/renderer/design/tokens.css`. This document describes the intent.

## Idea
A black wall with the hero on it. The art of the game brings the color, and the interface stays out of its way. It evokes Deadlock without copying its logos or its shop.

## Principles
1. **One second.** The main information of a screen is read at a glance.
2. **The swap is the star.** What changed because of the enemies gets the most emphasis.
3. **Honest.** Sample, rank and period appear next to the numbers. Weak data looks weak.
4. **Quiet.** Motion answers an action or shows a change, such as the hero that moves from the grid to its page. Nothing moves on its own. With reduced motion in Windows, nothing moves.

## Base
| Aspect | Direction |
|---|---|
| Theme | pure black background, neutral surfaces with a trace of violet, one level lighter each |
| Accent | the color that the game gives to the hero on screen. Red is for the brand and for what needs attention |
| Categories | weapon, vitality and spirit in the colors players already know, always with a text or label |
| Headings and numbers | Big Shoulders Display |
| Text | Outfit |
| Icons | our own set in `src/renderer/design/icons.tsx`, drawn for the sidebar and the logo |
| Smallest window | 980x640 |

The fonts have the SIL Open Font License and come inside the app.

## Components
In `src/renderer/design/ui.tsx`: item icon, hero face, button, switch, notice, answer of an action, empty state. The rail is fixed at 92 px, with an icon and a label on each screen. It does not fold. See `INTERFACE.md`, "Navigation".

