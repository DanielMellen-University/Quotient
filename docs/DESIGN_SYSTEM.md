# Quotient design system

Minimalist visual foundation for Quotient in Blood `pkg/ui` (QT-010),
following the QT-009 GO verdict. Tokens live in `ui/design.blood`,
reusable controls in `ui/components.blood`, and the component showcase
in `ui/showcase.blood`.

## Tokens

`ThemeTokens` carries one palette per appearance:

| Role | Light | Dark |
| --- | --- | --- |
| Canvas | `#FAFAFA` | `#111214` |
| Surface | `#FFFFFF` | `#17181C` |
| Ink | `#141416` | `#EAECEF` |
| Muted | `#5A5A60` | `#A7ABB3` |
| Hairline | `#E3E3E6` | `#2A2C31` |
| Accent | `#0072B2` | `#56B4E9` |

Borders are always 1px hairlines in the hairline color. Spacing is a
4px base scale with 8px rhythm (`SPACE_1` to `SPACE_7`: 4, 8, 12, 16,
24, 32, 48), with `snap_space` pulling arbitrary values onto the grid.
Radii are 8px for controls, 12px for cards, and pill for chips.

Curve colors are the six colorblind-safe Okabe-Ito hues, shared by both
appearances so a curve keeps its identity when the theme flips:
`#0072B2`, `#E69F00`, `#009E73`, `#D55E00`, `#CC79A7`, `#56B4E9`.
`curve_color` wraps its index around the cycle.

Ink on canvas and muted on canvas clear WCAG AA contrast in both
palettes; `contrast_ratio` and the design tests pin that.

## Typography and fonts

Three roles: UI, math, and mono for coordinates. The preferred
families are Inter, STIX Two Math, and JetBrains Mono, named first in
each `font_stack` with system fallbacks (`system-ui`, Cambria Math,
`ui-monospace`, and friends).

Quotient does not bundle subset font files. Subsetting those families
needs licensed font assets and a subsetting step this repo does not
have, and downloading unlicensed copies is not an option. Until that
changes, the Blood host resolves its system faces: regular for UI and
math, tabular mono for coordinates, at the type scale in
`ui/design.blood` (caption 12, body 14, title 20, display 28). If the
preferred family is installed on the host, stacks that resolve family
names will pick it up.

## Motion

Every transition runs 180 ms ease-out (`MOTION_MS`, `ease_out`,
`animate`, `animate_color`). Nothing bounces or overshoots. Reduced
motion jumps straight to the end state.

## Components

Built over Blood `ui.kit` where kit owns the interaction, and painted
with Quotient tokens where the palette must match the canvas exactly:

- `q_button` and `q_button_disabled`: kit button, medium size, control
  radius, primary, secondary, ghost, and danger kinds.
- `q_chip`: kit badge for quiet status labels. `q_action_chip`: small
  pill button for tappable actions such as Simplify and Factor.
- `q_surface_card` and `q_titled_card`: token surface, 1px hairline
  border, card radius, spacing-scale padding.
- `q_divider` and `q_divider_vertical`: exactly 1px in the hairline
  color, decorative for screen readers.
- `q_segmented_tab`: kit tabs in the pill variant, for the Solve and
  Graph switch. `clamp_segment` keeps a stale index in range.

Kit widgets theme themselves from the light and dark enum
(`to_kit_theme`); Quotient chrome, cards, dividers, and curves paint
tokens directly. That split is the current edge: kit-internal colors
such as the primary button fill follow Blood's palette, not the
Quotient accent, until kit accepts a custom theme.

## Showcase and goldens

`ui/showcase.blood` draws every component in one frame. Headless tests
step it through the `ui.web` surface in light and dark and pin control
count, quad count, and accessible names. SVG goldens under
`ui/goldens/` mirror the same layout and token values;
`scripts/design_golden.py --check` fails if they drift from
`ui/design.blood`. The SVG is a layout and palette snapshot, not a
raster screenshot of the GPU surface.
