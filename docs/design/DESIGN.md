# Allemni design system (Direction A)

The approved look is `docs/design/prototype-a.html`. Where this file and the prototype disagree on looks, the prototype wins; fix this file. Every UI task reads this file first.

Code lives in `packages/ui/src/styles/tokens.css` (tokens), `packages/ui/src/styles/base.css` (fonts, body, focus ring) and `packages/ui/src/primitives/` (components). `tokens.test.ts` checks every token and its contrast pairs; `pnpm lint` rejects raw colors, px values and physical directions outside `tokens.css`.

## Character

Notion-style app shell. Warm grey sidebar, white page, one ink for every neutral, blue only for actions and the current state. Hairline borders for structure, layered shadows for the few raised things. Calm, dense, 13–14px interface text.

## Tokens

Use the Tailwind utility (left column). The CSS variable is for SVG attributes and the rare `var()` in a style.

### Color

| Utility suffix | Variable | Light | Dark | Use for |
| --- | --- | --- | --- | --- |
| `bg` | `--bg` | `#ffffff` | `#191919` | Page background |
| `side` | `--side` | `#f7f7f5` | `#202020` | Sidebar |
| `fg` | `--fg` | `#37352f` | `#e3e2df` | All primary text, done steps, ink progress bars |
| `muted` | `--muted` | `#63625f` | `#a3a29f` | Secondary text, inactive nav, subtitles, captions |
| `faint` | `--faint` | `#a5a29a` | `#6f6e6b` | Decoration only: separators in breadcrumbs, carets, locked status ring. Never for text a learner needs (fails 4.5:1) |
| `hover` | `--hover` | ink 6% | white 5.5% | Hover fill, neutral chip, empty bar track |
| `press` | `--press` | ink 10% | white 9% | Current nav item, selected pill, switch off |
| `border` | `--border` | ink 9% | white 8% | Hairlines: panels, dividers, table rows |
| `input` | `--input` | ink 16% | white 14% | Edges of fields, secondary buttons, choices |
| `card` | `--card` | `#ffffff` | `#222222` | Panels, dialogs, buttons |
| `sunken` | `--sunken` | `#f1f1ef` | `#262626` | Page icon tile, notes, tutor chat bubble |
| `accent` | `--accent` | `#2868d6` | `#5b94ee` | Primary action, focus ring, current step, links |
| `accent-soft` | `--accent-soft` | accent 10% | accent 16% | Selected choice glow, learner chat bubble, accent chip |
| `accent-ink` | `--accent-ink` | `#ffffff` | `#0f1a2c` | Text on `accent` |
| `ok` / `ok-soft` | `--ok` / `--ok-soft` | `#387756` / 12% | `#6fb38d` / 16% | Mastered, streak days, success chip |
| `warn` / `warn-soft` | `--warn` / `--warn-soft` | `#9b6100` / 14% | `#dcaa55` / 16% | Corrections, "didn't know yet", caption highlight |
| `tile-a…d`, `tile-a…d-ink` | `--tile-*` | see `tokens.css` | | Icon tiles: a = orange (languages, new topic, tasks), b = green (practice, topics), c = blue (cards, reading), d = violet (talk, practice hub) |
| `scrim` | `--scrim` | black 42% | black 60% | Behind dialogs and the mobile drawer |
| `qr-paper` | | `#ffffff` | `#ffffff` | Behind the pairing QR code only |

Light `muted`, `accent`, `ok` and `warn` are the prototype's hues with OKLCH lightness lowered just enough to reach 4.5:1 on every surface they sit on, the current nav row's `press` included (prototype: `#787774`, `#2f6fde`, `#448361`, `#c2861f`). Dark `muted` is lightened for the same reason (prototype `#9b9a97`). Tile inks reach 4.5:1 on their tile too, because tiles carry letters (a plan's "TR"), not only icons; light `tile-a/b/c-ink` are darker than the prototype's `#c4621b`, `#2f7d6a`, `#2f6fde`. Do not lighten any of them back.

Dark mode follows the system (`prefers-color-scheme`). There is no in-app theme switch.

### Shape, depth, motion

| Utility | Value | Use for |
| --- | --- | --- |
| `rounded-xs` | 4px | Keyboard hints, text highlight marks |
| `rounded-sm` | `--r-sm` 6px | Nav rows, segmented cells |
| `rounded-md` | `--r-md` 8px | Buttons, fields, notes |
| `rounded-lg` | `--r-lg` 12px | Panels, choices, hub cards |
| `rounded-xl` | 14px | Dialogs, page icon, chat bubbles, composer |
| `rounded-full` | | Chips, pills, switches, play buttons, bars |
| `shadow-raised` | `--shadow-sm` | The one raised panel per view (today's session), hovered hub card, selected segment, switch knob |
| `shadow-overlay` | `--shadow-md` | Dialogs, mobile drawer, command palette |
| `ease-ui` | `--ease` `cubic-bezier(0.2, 0, 0, 1)` | Every transition |
| `animate-fade` / `animate-rise` | 160ms / 200ms | Scrim / dialog entrance, always behind `motion-safe:` |

A raised surface keeps `border border-transparent` so forced-colors mode still draws an edge.

## Type

Fonts are bundled with `@fontsource` (all OFL): Geist Sans (Latin and Turkish), IBM Plex Sans Arabic (Arabic, first in the stack when `lang="ar"`), Lora (`font-display`, English hub card titles and the logo mark only). No network fonts.

| Utility | Size | Use for |
| --- | --- | --- |
| `text-2xs` | 11px | Keyboard hints |
| `text-xs` | 12px | Chips, eyebrows, side labels, week letters |
| `text-sm` | 13px | Secondary lines, captions, field labels, hub card body |
| `text-control` | 13.5px | Buttons |
| `text-base` | 14px | Body interface text (the default on `body`) |
| `text-md` | 15px | Lesson prose (line-height 1.65, capped with `max-w-measure`, 62ch), level headings |
| `text-lg` | 16px | Section titles in panels, Turkish example lines, dialog step headings |
| `text-title` | 18px | Hub card titles (`font-display` in English) |
| `text-xl` | 20px | Dialog titles |
| `text-2xl` | 22px | Stat values |
| `text-3xl` | 28px | Lesson title, page title under 720px |
| `text-4xl` | 32px | Page title (`PageHeader`) |

Weights: 400 body, 500 nav, buttons and row titles, 600 section titles, 700 page titles. Page titles use `tracking-title` (-0.025em), lesson titles `tracking-heading`, eyebrows `tracking-eyebrow` with uppercase; all three are 0 under Arabic, where tracking breaks the joins. Numbers that change use `tabular-nums`. Headings `text-balance`, paragraphs `text-pretty`.

## Spacing and layout

- Base unit 4px (`--spacing`). Common steps: 2 (8px) inside rows, 2.5–3 (10–12px) between cards in a grid, 4 (16px) inside panels and between grid columns, 7 (28px) between page sections.
- Page column: `max-w-page` (880px) centered, 18px top, 24px side gutter, 16px under 720px, 80px bottom.
- Sidebar 252px. Rows 5px × 8px padding, 2px apart.
- Breakpoints (min-width): `desk:` 720px, the sidebar is visible and controls drop to their compact desktop size; `wide:` 860px, two-column grids (Today, hub, memory) appear.
- Phone width (under 720px): every control is at least 44px tall (`Button`, `IconButton`, `Select`, `Slider` do this already); the sidebar becomes a drawer from the inline-start edge.

## Components

All in `packages/ui/src/primitives`, exported from `primitives/index.ts`.

| Component | When to use |
| --- | --- |
| `Button({ variant: 'primary' \| 'secondary' \| 'ghost', size: 'md' \| 'lg' })` | `primary` once per view, for the one thing to do next. `secondary` for other real actions. `ghost` for toolbar, topbar and dialog Cancel/Back. `lg` only for the main call to action of a page. `pending` shows a busy, disabled button. |
| `IconButton({ icon, label })` | Icon-only actions: close, menu, play in toolbars. `label` is required and becomes the accessible name. |
| `Icon({ name })` | Any prototype icon (`icons.tsx`). 17px, 1.6 stroke, `currentColor`. `arrow` and `caret` mirror in RTL by themselves. |
| `Avatar({ face, color, size: 'sm' \| 'md' \| 'lg' \| 'xl', label })` | A Guru's face: one letter on a tile color (`a`–`d`), 22 / 32 / 64 / 88px with radii 7 / 10 / 18 / 24px (`rounded-avatar-*`). Decorative beside the name; pass `label` only when it stands alone. |
| `Chip({ tone: 'neutral' \| 'ok' \| 'accent' \| 'warn' })` | Short metadata: "Ready", "Later", "12 turns", plan level. Not for topic status. |
| `StatusIcon({ status })` | Topic status: `mastered`, `learning`, `next`, `assumed`, `locked`. Has its own translated accessible name, so a legend is enough; never add a word badge per row. |
| `Panel({ raised })` | Grouping surface with a hairline. `raised` for the single most important panel on a view. |
| `PageHeader({ icon, tone, title, subtitle, eyebrow })` | Top of every page: icon tile (neutral, or a `tone` for plan pages), 32px bold title, muted subtitle. Lesson pages use `eyebrow` and no icon. |
| `EmptyState({ icon, title, body, action })` | A list or page with nothing yet. Always say what to do next in `action`. |
| `ProgressBar({ value, label, tone })` | `value` 0–1. `ink` for level progress, `accent` for the current run. |
| `Tabs` | A few mutually exclusive pill choices (target level). Arrow keys move, RTL aware. |
| `SegmentedControl` | Equal cells on a tray (language switch in the sidebar footer). |
| `Switch({ checked, onChange, label })` | An on/off preference that applies at once. A native button with `role="switch"`. |
| `Dialog({ title, onClose, eyebrow, below, footer })` | Multi-step or blocking tasks (New plan). Render it only while open. Traps focus, closes on Escape, scrim click and the close button, returns focus to the opener. `below` holds a stepper; `footer` holds Back/Cancel on the start side and the primary action on the end side. |
| `Stepper({ steps, current, label, onPick, compact })` | A dialog's steps, in its `below`. `onPick` makes done steps (✓) buttons that go back; `compact` ("Step 2 of 6 · Calling") replaces the list under the desk breakpoint. |
| `Choice({ pressed, icon, tone, title, body })` | A toggle tile with a line under its title (New plan's kinds, a Guru's helpers). `CHOICE_RADIO` gives a `<label>` around a native radio the same look. |
| `Kbd` | Shortcut hints next to a label (⌘K, R, 1–4). |
| `Field`, `Select`, `Slider` | Form rows. `Field` wires label, description and error ids. |

Shared screen parts, outside `primitives`:

| Part | When to use |
| --- | --- |
| `JobSteps({ steps, aside })` (`screens/today/JobSteps.tsx`) | A background job's steps as rows (prototype `genPanel`): a glyph per state (done ✓, running, failed, waiting), the step name as an `h3`, a muted detail line and, while running, a `ProgressBar`. The state is also spoken (sr-only). Setup on Today, a plan being written (Today's draft card, the New plan Draft step, a rung on the ladder). |
| `PlanLadder({ plan })` (`screens/roadmap/PlanLadder.tsx`) | The top of a plan page (prototype `ladderHtml`): one tile per level (A1 → B1) or stage (Basics → Applied) in an `ol`, the level in `<bdi>`, its CEFR name or stage line, and a chip: "You are here" (accent, `aria-current="step"`), "Done", or "Written when you get close". A row on the Mac, stacked on the phone. On the Mac a plan the AI wrote offers "Write {level} now" and shows that rung's steps inline. |

Plan 2–4 leftovers, kept only until Tasks 4–8 move each screen over: `Badge` (use `Chip`), `Card` (use `Panel`), `ProgressMeter` (use `ProgressBar`), `Button variant="quiet"` (use `ghost`), and the color utilities `surface`, `surface-raised`, `surface-sunken`, `ink`, `ink-muted`, `success`, `warning`, `focus` and `shadow-lg`, which point at the new tokens. New code never uses them; Task 9 deletes whatever is left.

## RTL

- Logical utilities only: `ms-`, `pe-`, `start-`, `border-s`, `text-start`, `rounded-ss`. ESLint and `check-css-tokens` reject physical ones.
- Icons that point (arrows, carets, "next") mirror in RTL; `Icon` does this for `arrow` and `caret`. Play, check, search and other symbols never mirror.
- Turkish inside Arabic UI: wrap it in `dir="ltr" lang="tr"`. Mixed values (names, numbers, level ranges like "A1 · 62%") get `dir="ltr"` or `<bdi>`.
- The mobile drawer enters from the inline-start edge, so from the right in Arabic.
- Arabic copy comes from the prototype's `ar` strings where they exist; new Arabic strings are listed in the task report for native review.

## Do and don't

Do:
- One `primary` button per view.
- Status as `StatusIcon`, with one legend at the top of the list.
- Accent only for the next action, the current state, focus and links.
- Hairline borders for structure; a shadow only for the raised panel and overlays.
- Hover styles under Tailwind's `hover:` (already gated to hover-capable pointers).
- Every string through use-intl, in `en` and `ar`.

Don't:
- Word badges for status ("Unverified", "Mastered") on every row.
- Accent for decoration, headings or icons that are not actions.
- `faint` for text a learner needs to read.
- Raw colors, px values or arbitrary `[...]` utilities outside `tokens.css`.
- Motion without `motion-safe:`; transitions on `all`.
- Network fonts or icon fonts.
