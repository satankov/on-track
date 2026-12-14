# threadstr UI cookbook

Stable design contract · established 2026-10-26 from the current flat UI.

Read this before changing any product UI, including a small control or dialog.
The [visual cookbook](branding/threadstr/ui/index.html) demonstrates the rules
with the real [application stylesheet](src/client/styles.css). The
[logo kit](branding/threadstr/v1/README.md) owns artwork usage.

## Overview

threadstr is a private project notebook used repeatedly throughout the day.
The interface should feel quiet, compact, and flat: content establishes hierarchy;
tonal surfaces group controls; borders and motion communicate specific states.
The signature is a restrained project accent, a chronological message stream,
and the approved ribbon wordmark. Settings remain a desktop workspace.

### Authority and maintenance

- The user's latest explicit direction takes precedence. Otherwise use this
  contract without asking the user to repeat fonts, margins, or control styling.
- `src/client/styles.css` owns executable color tokens and component geometry.
  It imports [task-status.css](src/client/task-status.css) for the segmented
  controls. [TaskStatusGlyph.tsx](src/client/TaskStatusGlyph.tsx) owns the
  production ring, half disk and checked disk.
  This document owns their intended use and the preferred patterns for new work.
  The cookbook imports that stylesheet; it is a visual reference, not a second
  component library or a copy of the token declarations.
- Values below are the approved baseline, not permission to silently redesign
  existing screens. When code and this contract disagree, inspect the affected
  component and Git diff. Preserve explicit user decisions; fix or document the
  discrepancy in the same scoped change. Do not infer a new standard from a
  legacy selector or an accidentally duplicated value.
- Changes to a shared rule must update this contract, its cookbook specimen, and
  the affected production selectors together. No new design-system dependency,
  font package, CSS framework, or broad token migration is needed to use this.
- Pixel equivalents assume the browser's normal 16px root. Preserve browser font
  scaling; do not impose a root pixel size to force the equivalents below.

## Colors

Use semantic custom properties. Do not put raw white, black, brand hex values, or
per-theme conditionals inside new component styling. The visual cookbook lists
the complete active palette, including inherited values, directly from CSS.

| Role / token                        | Light   | Neutral | Dark    |
| ----------------------------------- | ------- | ------- | ------- |
| App canvas `--canvas`               | #f3f5f7 | #30343a | #111417 |
| Group / bubble `--paper`            | #ffffff | #383d44 | #181c20 |
| Sidebar `--rail`                    | #f0f2f6 | #292d34 | #0e1116 |
| Workspace `--history`               | #f6f7fa | #32373e | #14181d |
| Icon control `--control`            | #ffffff | #444a52 | #242a30 |
| Hover `--hover`                     | #e3e7ee | #454c57 | #262e38 |
| Pressed `--press`                   | #d7dee8 | #505966 | #303b49 |
| Selected `--current`                | #dce7ff | #344e77 | #203963 |
| Selected hover `--current-hover`    | #ceddff | #405984 | #2a4777 |
| Selected text `--current-ink`       | #1d489f | #c9ddff | #b4cfff |
| Included branch `--branch`          | #e8eef9 | #303d50 | #192638 |
| Branch text `--branch-ink`          | #425d88 | #aec4e1 | #95afd3 |
| Branch line `--guide`               | #547ac0 | #95b2ed | #7a9cd7 |
| Composer `--field`                  | #ffffff | #3e444b | #20262c |
| Primary text `--ink`                | #191c24 | #f4f6f8 | #f4f6f8 |
| Secondary text `--muted`            | #586275 | #c7ced9 | #b6c0cf |
| Placeholder `--placeholder`         | #616b79 | #bdc6d1 | #a6b2c2 |
| Structural separator `--line`       | #e8ebef | #3a4047 | #252b31 |
| Strong separator `--line-strong`    | #d8dde3 | #626b76 | #444c56 |
| Control boundary `--control-border` | #8a929c | #939eaa | #6e7a87 |
| Control focus `--focus`             | #1d52bc | #a4c4ff | #98bdff |
| Primary action `--button-primary`   | #295acb | #3264ce | #3264ce |
| Action text `--on-action`           | #ffffff | #ffffff | #ffffff |

### Accents and specialized surfaces

- Create and Edit share a wrapping radio group. Start with Coral, Amber, Moss, Ocean, Iris and Slate, followed by Guava, Honey, Jade, Lagoon, Orchid and Periwinkle. Graphite, Mist and Linen finish the group. Show the selected name next to Accent. New projects start on Coral.
- Mix plain project color into paper at 24% in Light, 8% in Neutral and 10% in Dark. The three neutral choices have dedicated surfaces for each theme. Keep a contrasting edge around dark swatches on dark backgrounds.
- Guava moves from apricot to rose, Honey from gold to copper, Jade from sage
  to teal, Lagoon from teal to blue, Orchid from lavender to plum and
  Periwinkle from powder blue to violet. Each conversation paints one 165° gradient
  across the bounds of its outgoing bubbles, with the project tint at 47%.
  Dates and replies interrupt the paint. Scrolling keeps the color anchored to
  each message. Filtering and layout changes fit it to the rendered messages.
  Project search fits each conversation separately. Interpolate swatches and message gradients in [OKLCH with the shorter hue arc](https://www.w3.org/TR/css-color-4/#interpolation-space), keeping the same sRGB stops as a fallback. Sample contrast throughout the ramp, including links and labels.
- Participant messages use solid paper in conversation history and search.
- Message links and metadata use `--message-link` and `--message-muted`.
  Attachments use their own `--attachment-*` foreground, status, and surface
  pairs. Do not substitute generic muted text on a dark attachment inset.
- Errors, warnings, success, and search use `--critical`, `--critical-soft`,
  `--warning`, `--success`, `--search-match`, and `--search-match-ink`. Include
  text or an icon/state marker; color alone cannot communicate status.
- Theme preference is Light/Neutral/Dark, database-backed; Light is the fresh-database fallback.
  Theme changes colors and native `color-scheme`, never layout or type metrics.

## Typography

Use `Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`.
Inter is a preference in the stack, **not a bundled or downloaded font**. Rendering
uses available system fonts. `font-synthesis: none`; controls inherit the family.
Do not add a second display font. Use monospace only for code, commands, or
technical values. Use the approved SVG for the logo; preserve the existing
`.brand-fallback` text in forced-colors mode when the SVG is hidden.

| Role             | Size              | Weight | Line height / tracking     | Existing selector                       |
| ---------------- | ----------------- | ------ | -------------------------- | --------------------------------------- |
| Settings title   | 1.4rem / 22.4px   | 650    | normal / −0.02em           | `.settings-workspace-header h1`         |
| Dialog title     | 1.4rem / 22.4px   | 650    | 1.3 / −0.025em             | `.project-dialog h2`                    |
| Chat title       | 1.12rem / 17.92px | 650    | 1.3 / −0.025em             | `.chat-heading h1`                      |
| Message prose    | 0.95rem / 15.2px  | normal | 1.52 / normal              | `.note-body`                            |
| Settings section | 0.9rem / 14.4px   | 650    | normal / −0.02em           | `.settings-panel-copy h2`               |
| Settings row     | 0.84rem / 13.44px | 500    | normal                     | `.project-label-option`                 |
| Field label      | 0.78rem / 12.48px | 650    | normal                     | `.project-settings-fields .field-label` |
| Help below group | 0.75rem / 12px    | normal | 1.5                        | `.field-help`                           |
| Standard button  | 0.8rem / 12.8px   | 700    | normal                     | `.button`                               |
| Composer Send    | 0.72rem / 11.52px | 750    | normal                     | `.send-button`                          |
| Participant name | 0.72rem / 11.52px | 800    | 1.2                        | `.message-sender`                       |
| Timestamp        | 0.68rem / 10.88px | 700    | normal                     | `.message-time`                         |
| Message label    | 0.65rem / 10.4px  | 700    | 1.2                        | `.message-label`                        |
| Toolbar caption  | 0.6rem / 9.6px    | 800    | normal / 0.09em, uppercase | `.markdown-tools-label`                 |

The small metadata/caption roles are existing compact UI exceptions, not sizes
for new body text, instructions, or ordinary controls. Use the nearest role;
do not invent intermediate font sizes. Keep sentence case except established
rail/toolbar captions. Long message text wraps; project names and chat titles
may truncate with ellipsis. Preserve full accessible names.

Large Home/empty-state headings and the mobile chat title (1.65rem) are existing
contextual exceptions. Never transplant their display sizes into settings.
Do not infer guaranteed font-file weight availability from the CSS weight number.

## Layout & Spacing

Default spacing vocabulary for new compositions: **4, 8, 12, 16, 24, 32, 48px**.
Existing component contracts below include deliberate 6/10/14/20/28px values;
reuse them inside those families rather than rounding every value globally.

| Relationship             | Contract                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------- |
| App frame                | 100dvh; rail `clamp(260px, 22vw, 300px)`; remaining workspace `minmax(0,1fr)`         |
| History column           | `--chat-column-width: 1040px`; filter rail 128px                                      |
| Settings right gutter    | `--settings-gutter: clamp(20px, 3vw, 40px)`                                           |
| Settings left gutter     | **3 × right gutter**, measured from workspace edge, after sidebar                     |
| Desktop settings content | max 840px; left aligned; no auto-centered narrow card                                 |
| Settings heading         | 28px above; align left edge with panels and backup feedback                           |
| Settings sections        | 24px vertical margin; clear background on outer panel                                 |
| Edit form                | Content width plus both gutters, capped at 100%. Fields have 6px above and 32px below |
| Edit controls            | Back and Save changes stay in a fixed header with 16px vertical padding               |
| Field groups             | 24px between; label 8px above; help 8px below, inset 4px                              |
| Group row                | min 48px, padding 10px 14px, gap 12px; natural height for wrapped text                |
| Name / General row       | min or fixed height 50px as implemented                                               |
| Messages                 | 18px between day groups; 10px date-to-list; 8px between messages                      |
| Bubble                   | padding 11px 15px 8px; max stack `min(760px,82%)`                                     |

At a 1440px viewport, sidebar ends at x=300 and settings content starts at x=420:
120px left gutter, 840px maximum content, 40px minimum right gutter. At 1024px,
left gutter is 92.16px; width shrinks to fit. **Do not change both gutters when
the requested adjustment is to the left margin.**

### Responsive rules

Desktop browsers are the sole target for new UI, mockups and compatibility checks. Verify pointer and keyboard workflows on desktop. Mobile design, device emulation and phone screenshots require an explicit request for mobile work. The breakpoints below describe the shipped layout.

- Above 760px keep the desktop sidebar/workspace model. At ≤960px message
  actions sit below the bubble. Devices with coarse pointers or no hover
  keep those actions visible below the bubble at every width.
- At ≤760px use the single-pane app; project detail hides the project rail.
  Settings navigation is horizontal, theme previews become one column, and
  **both settings gutters are 16px**. The triple desktop inset does not apply.
- At ≤420px preserve composer toolbar access and full-width input. Use the
  existing compact control rules, not a second mobile composition.
- Chat has 600px container queries independent of viewport width; inspect these
  when changing search or examples. Home's 1100px breakpoint is Home-specific.
- Verify desktop layouts at 1440×900 and 1024×768. At 200% desktop browser zoom, wrap
  labels/help and keep actions reachable. Local tables/code may scroll; the
  document must not gain horizontal overflow.

## Elevation & Depth

Flat does not mean removing state or accessibility. Resting containers use tonal
separation, whitespace, and alignment. No decorative bright outline around a
composer, participant bubble, message label, rail Add/Settings button, history
arrow, label popup, or settings group. Never nest a cosmetic card behind a group.

| Treatment                       | Allowed use                                                                      |
| ------------------------------- | -------------------------------------------------------------------------------- |
| No border / no shadow           | Normal grouped settings, bubbles, composer, icon buttons, labels                 |
| 1px `--line`                    | Composer toolbar separators and table cells                                      |
| 1px `--line-strong`             | Compact sender control boundaries                                                |
| 1.5px `--muted`                 | Unchecked square checkbox; meaningful off-state affordance                       |
| 2px `--focus`, offset 1px       | Keyboard focus for non-text controls                                             |
| `0 12px 34px` shadow at 22%     | Floating message action and label popups                                         |
| `0 20px 60px` shadow at 22%     | Create dialog only                                                               |
| Transparent → `--history`, 32px | Composer's top fade; `pointer-events:none`; no black band                        |
| Content mask, final 3.75rem     | Collapsed message text fades into the underlying bubble gradient above Show more |

Overlay backdrops use `--overlay` at 54% with 3px blur, applied once to the native
`::backdrop`. The full-viewport dialog shell is transparent and resets native
maximum dimensions so its content stays centered. Blur is an overlay
exception, not a glass visual system for ordinary product surfaces.
Center **Future message** with a 15px clock between fine fading rules.
Use the project accent for the rules, pill fill and ink. Mix the accent
12% into paper and 35% into ink to preserve text contrast. Each future
footer keeps a 13px clock visible even when times are hidden. Behind the
future rows, fade the project accent in to 14% over the first 24px from
the divider, through 8% of its tint at 65% of the region, then to clear
at the end of the timeline. Feather both sides over 16% of the width.
The glow spans all visible dates and follows message height changes.
Hide the glow in forced colors and keep the divider and clocks visible.

Keep the existing stacking relationships: normal content 0–2, composer 3,
history arrows 4, global error 5, dialog backdrop 10, label popup 12 inside its
message context. Native modal dialogs use the top layer. A larger number alone
does not fix clipping or a parent stacking context.

### Motion

- Small hover/reveal transitions: 140ms ease. New transitions belong inside
  `prefers-reduced-motion: no-preference` when movement is involved.
- Message arrival: 220ms, opacity and translateY(6px),
  `cubic-bezier(0.2,0.75,0.25,1)`.
- Accepted send/edit-save attempt: 720ms accent outline pulse; it starts before
  the API completes and must not imply persistence. Message arrival follows the
  saved result. Reduced motion gives 180ms static feedback and no translation.
- Read-only example feedback is its existing 800ms state. No loops, parallax,
  animated gradients, or spring effects for ordinary controls.
- In forced colors, hide decorative fades and restore system-colored boundaries
  and checked states. Never suppress focus in the name of flatness.

## Shapes

| Family                                      | Radius / size                                                                            |
| ------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Settings groups, fields, task cards, popups | 16px                                                                                     |
| Composer                                    | 20px                                                                                     |
| Create dialog                               | 24px, max-width 560px, padding `clamp(20px,4vw,32px)`                                    |
| Text commands, filters and navigation rows  | Full pill ends. Standard commands have a 40px minimum height and 15px horizontal padding |
| Square icon actions                         | Circle. Rail Add and Back are 38×38px, composer tools 36×36px, history arrows 44×44px    |
| Checkbox                                    | 5px, 22×22px square inside a clickable row                                               |
| Accent swatch                               | Circle 28px inside a 44px target                                                         |
| Message bubble                              | 20px with one 8px corner at bottom right for own notes and bottom left for replies       |
| Text label                                  | Pill, min-height 18px, padding 1px 6px                                                   |
| Attachment group and row                    | 16px and 8px respectively                                                                |

Use the shared radius tokens on the interactive surface. Keep the workspace edges straight.
Prefer 44px targets for new standalone icon actions. Existing compact controls
may be smaller; verify target size/spacing and do not shrink them further.

## Components

### Project rail

The rail header, footer and edge meet the surrounding surfaces without dividing lines.
In Chats, keep **Search all projects** visible between the rail header and the scrolling list. Use the paper search pill at 34px high with the existing 18px magnifier and a 38px calendar command. Keep the standard in-thread field at 44px. Applied dates occupy a compact 34px row below the field. Reuse the Dashboard selection fill and foreground, calendar glyph, and independent trailing ×. Omit the repeated month and current year. A single day appears once. The accessible name and tooltip include both full dates. The date picker uses the message popover surface with 16px corners, primary endpoints, a continuous selection fill, and Cancel and Apply. Keep the field fixed as results scroll. Group title matches by rail section and put message excerpts below them.

The footer holds an icon-only workspace switch in Dashboard, Chats, Settings order. Right-align its capsule 15px from the rail edge. At rail widths of 260–300px the capsule is 142–166px wide. Three equal cells center the 20px glyphs in 38px targets. The blue thumb uses a white glyph, fills one cell, sits 3px inside the track and slides in 150ms. Give the track and thumb fully rounded ends. Their fills define both shapes. The conversation header shares the history surface.

A project or child occupies one title row, at least 40px high (44px on narrow/touch layouts).
Hover or keyboard focus reveals a trailing strip ordered **Alert, Pin/Unpin, Archive, Delete**.
Use the shortcut disclosure on touch. Preserve title truncation and an independent title target.
Archived conversations offer Restore in the Archive position. Keep the actions reachable
while the pointer moves between them. On a hover-capable device, leaving the row
closes mouse-revealed shortcuts, including after selecting the title or toggling an action.
Keyboard users can tab across the actions and use Escape to dismiss.

An enabled manual Alert uses the same red dot and soft halo as the Alert history filter,
both at rest and in the expanded strip. The inactive shortcut uses the muted dot.
Clearing it returns the row to its message-derived Attention state. Expose the meaning
and current state in accessible text. Display mutation errors beside the affected row.
Section headings contain their name and disclosure chevron. The wordmark stands alone.

### Desktop task dashboard

Keep the rail in place across Chats and Dashboard. Both workspaces join visible children with a tree line. The current row has a blue fill and heavier type without a checkmark. Chats highlights only the open conversation. On Dashboard, Main includes every active subthread. Give these children a dimmer blue group fill, softer text and an accessible description of their inclusion. Only the selected row is current. The heading keeps the full active count when folded or clipped. Each workspace remembers its own selection, tree expansion and scroll position while switching. A first visit to Dashboard shows all active threads.

Reveal the dashboard by extending `--rail` from left to right across the content area in 220ms. Reverse from the current position when switching back. Reduced motion switches immediately. Place Sort and View above the board in the 42px history-filter family. When a thread is selected, add **Clear selection** immediately after View. Use the selected blue fill and text for Clear selection. Sort and View keep their neutral surface with any saved preferences. Show the choices inside the menus. Sort reveals Default, Attention and Date on hover or keyboard focus. Its expanded track and selected segment share the borderless, fully rounded Tasks treatment. View uses the standard square checkboxes and indents **Split by subthread** under **Split rows by project**.

Use plain project headings with horizontal separators. Keep project colors on tasks and omit vertical accent marks. Give the two active columns the available width. Fold Done to its glyph, name, complete count and disclosure. Its heading and folded surface accept status drops. Cards use flat message surfaces, a 0.84rem read-only Markdown excerpt, the status capsule and the existing Attention mark. Show the full source path on a flat board. In project rows show only a child name when present. Nested Main and subthread headings supply the entire path. The card's accessible source action always names the full conversation. All rows share one batch of 20 completions. [Desktop dashboard specimen](branding/threadstr/ui/index.html#task-dashboard)

### Settings and Edit project

Use **heading → one adjustable group → useful note below**. Reuse
`.settings-workspace`, `.settings-panel`, `.project-settings-fields`, `.field-label`
and `.field-help`. Outer panels are transparent. No title echo, eyebrow, or
introductory sentence explaining that this is the settings screen.

- Edit has an accessible main landmark named Edit project, no visible duplicate
  title. The Settings-style back arrow (accessible name “Back to project”) comes first,
  at the top left. Save changes sits on the right in the same pinned header. Only the fields scroll. From the name, Shift+Tab focuses Save, then Back.
- Project accent: one wrapping swatch strip, native radios, visible check on
  selected swatch. Color names remain accessible, not printed beside every dot.
- Task status has a fixed group above Project labels in both project and subthread
  settings. Show the three named status glyphs at 18px on a single flat settings
  row. Align its square checkbox and the Message display checkbox with the 44px
  checkbox column at the far right of Project labels. Center each 22px checkbox in that column with 11px to the right edge. The note below Task status explains what turning it off does.
- Project labels: one column, icon then name then right-aligned square checkbox.
  On = filled square with check; off = empty outlined square. No iPhone switch.
  Optional rows use a quiet two-line drag handle in a 36px left column with a
  44px target. The entire row follows the pointer; neighbors shift to open its
  destination. Stable layout slots support hit testing and autoscroll. Use the
  dragged row's center, including its grab offset, and the final release coordinates
  to choose the destination. Releasing outside the list cancels the move. Arrow keys and
  Home/End reorder from the focused handle; selecting a handle and then another
  provides a tap alternative. Escape cancels. Keep touch scrolling on the rest
  of the row; only the handle has `touch-action:none`.
  Built-in and custom rows share a 48px base height, 44px symbol and checkbox
  columns, flexible name, 44px controls, and settings-row typography. Built-in
  values stay read-only. Custom inputs have accessible names and visible `☆` /
  `Label name` placeholders; no field headings. Every filled custom row has a
  small × action left of its checkbox, including saved and shuffled labels;
  removal applies on Save and restores focus to a neighboring control. Keep one empty
  row last until five custom slots are occupied. Typing a name or symbol
  activates it and reveals the next empty row without losing focus. Empty rows
  have no handle/actions and never enter Save. Fully cleared custom rows collapse
  into one blank, including saved labels; Save removes their definitions and
  message tags. Retyping before Save retains the current row's identity.
  Custom names allow eight grapheme characters and one optional glyph; field
  errors appear while typing. Keep the concise limits/disablement note,
  with keyboard/tap reordering details in the handle's accessible description.
  Display the built-in `open-question` label as “Question”; its stored canonical
  name remains unchanged for backup compatibility.
- General uses the same row/checkbox. Backups keep left-side selection checkboxes
  because these are bulk selection lists, not setting switches.
- Archive, Restore and Delete belong to the project or subthread’s rail shortcuts.
  A save error appears in the pinned header, with the draft ready to retry.
- Create project reuses the same field/swatch treatment in a real modal dialog.
  Keep its accessible title, Cancel/Create actions, Escape and focus restoration.
  Place “More settings in Edit project.” in the action footer using `.field-help`,
  vertically aligned with Cancel/Create. Keep the buttons together and right
  aligned; wrap the hint above them when narrow.
  Let `showModal()` establish initial focus and remember the opener; do not move
  focus into the form before opening the native modal.
- Appearance uses native radio previews, a check, and Selected text. Selection
  does not require an extra bright card outline. Focus is still visible.
  Previews wrap into as many 180px-minimum columns as the workspace can hold;
  a constrained desktop window must keep all choices reachable.
- Backups reuse field-label, settings-row, and help typography. Put export
  feedback directly after export actions, file-check feedback beside the file
  picker, and import feedback after import actions. Announce progress and errors,
  show the active action's busy label, and preserve selections for retry.

### Buttons, fields, and state

New project and Edit use a borderless paper surface. Save changes, Create and
the composer’s Add and Save share the primary blue fill and white text. Use
`--hover` for neutral hover, `--current` and `--current-ink` for selection,
`--current-hover` for a hovered selection, and `--focus` for keyboard focus.
Attachment actions use their local surface and foreground pair. Preserve disabled,
pressed and keyboard-focus states.

Text-entry fields use the native insertion caret to indicate focus. Keep their
edges clear of borders, outlines and focus shadows, including the surrounding
search and composer containers. Apply the same rule to names, custom labels,
sender, timestamp and add/edit textareas. Buttons, checkboxes, swatches and other
non-text controls retain visible keyboard focus. Associate validation errors
with their fields and announce submission feedback near its action.

### Project subthreads

The project row is Main, with no project-level chevron. Clicking it opens Main
and reveals children; clicking the already-open Main collapses children without
closing Main. Child text and Show all indent 24px. Child titles use regular weight except on the selected row. Child hover/selection backgrounds span the same full width as Main.
Show five active children, pins first, keeping the selected child visible;
Show all expands in place. Preserve
candidate title-only rows and Attention indicators.

Child headers contain a muted clickable root, slash, and child title. At 420px
and below, Back and the title sit above the actions within the existing header height. Both titles
have min-width:0, single-line overflow and independent ellipsis; actions stay
visible. The root consumes at most 40% of available title space and short names
remain adjacent. Use the same branch glyph in New subthread and message actions.

Centered muted date-style markers show Independent subthread, Subthread from a
linked source, or Continued in a linked child. Never quote the source. Deleting a source message leaves its continuation link
at the same date and history position; the child’s source link focuses that marker.
Deleted source conversations receive explicit fallback text. Links retain visible keyboard focus.

Editable messages expose Label and More. Label opens the checkbox picker. In history,
Select messages comes first in More. The remaining actions are Continue in subthread,
Copy message, Edit, Delete and Open message in history where available. Reserve space for the two triggers on desktop and keep the
actions reachable on narrow screens, by keyboard and by touch. Creation asks for a name only. Child Edit exposes name, labels and message display. Children inherit their project accent. Search uses a native Project checkbox for whole-project
scope, including archived conversations. These new layout decisions target desktop.

### History filters

Preserve the existing filter width and button geometry. Labels use the existing
icon/name/count columns and truncation; adding definitions must not widen the
sidebar. On desktop its grid area spans both history and composer rows down to
the viewport bottom; composer growth cannot shorten the rail. Composer padding
and fade start in the right grid column. The filter list scrolls only when its
contents exceed that available height; its natural height puts the
centered, quiet `⌘/Ctrl + multiple` hint immediately below the final label, without a
checkbox or bottom anchoring. The hint shares the send shortcut's 0.64rem size,
normal line height, 400 weight, inherited font and muted color. Each selected button is pressed; All represents
the empty selection. Mobile retains horizontal filters with the hint underneath.
Mouse clicks use platform modifiers. Each count covers the current conversation,
or the project when Project search is active, before applying other filters.

When Task status is enabled for the active conversation, the desktop Tasks row sits directly below All while ordinary filters scroll. Disabling it hides the row and clears its status selections, including during project-wide search. It uses the native 42px filter row. Pointer or keyboard focus reveals three horizontal segments to its right at the same height and type size as the row. Clicking Tasks or pressing Enter/Space on it selects all three statuses. Arrow keys move into the segment choices. A plain status selection replaces the filter set. ⌘ on macOS or Ctrl on other desktops toggles individual statuses. Show every selected segment and count messages in any of those states before applying other filters.

### Message stream, composer, labels, attachments

- In a message’s More menu, **Select messages** checks the invoking message and opens a selection bar
  in the composer's place. Align native square checkboxes in one left gutter
  for both senders. Shift-click or Shift+Space extends the selection from the
  last picked message through the current message, inclusive. Select all picks
  every message in the current filtered history. Show the count alongside
  Select all, Cancel, Copy, Move, Export and Delete.
  Keep the draft and reading position when returning from the destination
  picker. Confirm deletion with the count and source conversation.
- Export opens a flat review workspace with the Edit gutters, Back, format
  radios and an optional Include message labels checkbox. Preview the exact text
  on paper with persistent Copy text and Download actions. Back restores the
  selection and reading position. Feedback and manual clipboard recovery stay inline.
- Copy and Move use the Edit project's workspace layout. Keep Back, the
  title and search field above a scrolling list, with the counted action
  always visible below it. Use compact project rows matching the sidebar.
  A disclosure chevron marks projects with available subthreads.
  Clicking a project selects its main conversation and expands or collapses
  its indented subthreads. The project row itself names that destination.
  Choosing a subthread selects it instead. Search reveals matching subthreads.
  Omit archived projects and their children, and archived subthreads in active
  projects. Destination messages use the ordinary bubble,
  sender, time, label chips and editing controls.

- General’s **Always show message time** defaults on. When switched off, hovering
  anywhere across a message row reveals its bottom-right time. Keyboard focus
  within the row or a tap also reveals the time. Reserve its space to keep
  labels and bubble geometry stable.
- Own bubbles align right; participants align left with a sender label and
  neutral surface. Preserve readable Markdown, long-word wrapping, code/table
  scrolling, collapse/expand state, and complete copy/edit behavior.
- On hover, **Show more** and **Show less** switch from `--message-muted` to
  `--ink` and gain an underline with a 2px offset. Keep the background
  transparent and preserve the pointer cursor and keyboard focus ring.
- Render a single Enter as a line break in Markdown prose. Task list items use
  the same 22px square, 5px corners and checkmark as message selection.
  Each native checkbox has the task text as its accessible name. A click,
  tap, or Space saves the check. Keep clipped tasks outside the Tab order until
  Show more reveals them. Read-only Examples and message selection disable edits.
- Wrap Markdown tables in `.message-table-scroll`, a named keyboard-focusable
  region with local horizontal scrolling. Tables retain their content width;
  the bubble and its grid track stay within the message column. Collapsed content
  must not leave clipped links or table regions in the Tab order.
- Align draft save status to the trailing edge of the composer in muted 0.68rem text.
  Show “Draft saved” after the local write and file uploads finish. Unavailable
  files identify themselves inside the existing attachment chips. Place a
  retryable error directly above the composer.
- Sender and Format share 46px helper rows. Give the 32px formatting
  tools distinct 18px line icons and hints for Inline code and Code block.
  The 36px timestamp command shares the rail calendar icon, popover, month
  grid, action row and active pill. Use Date and Time above the single-day
  grid and open the popover above the toolbar.
- The full-width textarea uses 24px lines and grows to eight lines. A 36px
  top-right control expands it to 12 lines and collapses it again. Its
  16px vertical chevrons point outward to expand and inward to collapse.
  Keep text and the scrollbar clear of this button. Keep the outer height
  cap and reachable toolbar on short viewports.
  At mobile widths reserve 260px above/below the composer (300px with search)
  within its viewport height cap, accounting for the two-row filter area.
- Label chips are borderless muted tonal pills; icon-only labels have transparent
  backgrounds. Reuse `LabelGlyph`, existing SVG icon components and catalog.
- A task sits first on the existing label line in a 25 × 18px capsule. Its muted project color and white glyph distinguish it from ordinary chips. All three glyphs share a 14px canvas, centered ring and rounded stroke. To do is an empty ring, In progress fills its left half, and Done fills the whole circle with a check cut out of the center. Expanded Tasks uses a borderless capsule with fully rounded ends and equal insets around the selected segment. The inline track stays label-sized. Its selected segment slides over 130ms and moves immediately with reduced motion. The trailing × clears the state.
- The label picker opens directly to a full-width horizontal status row. Status and ordinary rows share a minimum height of `max(34px, 2.125rem)`, 0.76rem type and 650 weight, so both scale with desktop text settings. A subtle divider separates the selector from the single column of ordinary labels in their configured order. Keep the fieldset’s name accessible. [Interactive cookbook specimen](branding/threadstr/ui/index.html#task-status)
  When the available status row is 18rem wide or narrower, place each glyph above its name. Keep all three names and the clear button visible without horizontal scrolling.
- Label popup: native checkbox choices, keyboard/Escape/focus behavior, automatic
  up/down placement within the viewport. Shadow separates the floating layer;
  do not add a bright keyline. In forced colors, restore a system-colored border.
- Attachments use the same neutral inset across project accents, with compact metadata and named Open/Show in
  Folder actions. Missing/unavailable/error states remain readable. Never make
  a decorative card imply that a blocked native action is available.
  Point to Settings → General only when the file-type checkbox can help.
  Keep that checkbox in its own General group. The warning dialog shows the
  complete filename, focuses Cancel first and offers Open anyway.
  Wrap explanations instead of ellipsizing them. The visible file-picker button
  is the composer's attachment Tab stop; its hidden file input is not a second one.
- Show a saved picture above its file row, centered and uncropped in a frame
  up to 400 × 225px. A message with several pictures uses 96 × 72px thumbnails
  beside the filenames, shrinking to 72 × 54px on narrow screens. Preserve file
  order, intrinsic aspect ratio and the visible controls for each attachment.
  Reserve frame space while loading. Clicking a picture opens a fitted modal
  with its filename and a Close button. Escape returns focus to the picture.
  Preserve the attachment's existing Open and Show in Folder capabilities when a
  preview is unavailable.
- Search defaults to the current conversation; Project includes Main and all
  children. Reuse the quiet compact field, counts,
  clear action, no-results feedback, and the existing highlight color pair.
  Search matches inside bubbles have a thin outline in the match text color so
  they stay distinct on every project tint. Opening a result marks the
  entire destination row with the message-selection fill and fades it out
  within 900 ms. Keep its position and focus stable. Reduced motion shows
  the same fill briefly without animation. Forced colors use the system highlight.
- Hover anywhere across a message row to reveal Label and More, including the
  empty space beside the bubble. A mouse-opened popup stays open while the
  pointer moves across the row or into the popup. Leaving both dismisses the
  popup and hides the hover toolbar. Keyboard navigation and touch also expose
  the controls.

### Icons, branding, copy, accessibility

- Reuse local inline SVGs: `currentColor`, no fill for line icons, rounded caps
  and joins, usually 1.8px stroke. Common glyphs 15–20px; project-label glyph 18px.
  Existing semantic emoji for Risk/Milestone remain catalog choices, not a new
  decorative emoji language. Icon-only buttons need accessible names.
- Full approved threadstr wordmark in the rail; thr only for compact marks.
  Preserve SVG geometry/aspect ratio and theme variant. The app's 115.2px rail
  wordmark is a compact integration exception to the branding kit's preferred
  192px display width; never enlarge the rail just to satisfy the general guide.
- Copy should name the outcome: Save changes, Back to project, Archive project.
  Retain instructions only for consequences, recovery, storage scope, or a
  non-obvious action. Plaintext backup and replacement warnings are necessary.
- Accessible semantics survive visual simplification: label/input, fieldset/
  legend, checked/pressed/expanded state, current navigation, alert/status regions.
  Avoid a custom div masquerading as a checkbox or button.
- Aim for WCAG 2.2 AA: normal text 4.5:1; applicable UI/focus boundaries 3:1.
  Subtle decorative dividers need not carry control recognition. Verify actual
  foreground/background pairs and keyboard behavior in all three themes.
  Passing token tests alone is not a complete accessibility audit.

## Do's and Don'ts

| Do                                                    | Avoid                                               |
| ----------------------------------------------------- | --------------------------------------------------- |
| Use one tonal surface for related controls            | Nested background wrappers and outlined rows        |
| Use the documented 3× desktop left gutter             | Centering a narrow mobile-like settings card        |
| Put meaningful notes below controls                   | Repeating the page title or explaining obvious tabs |
| Use empty/checked square states with native inputs    | Apple-style switches or color-only selection        |
| Fade into the adjacent surface                        | Black shadow bands behind the composer              |
| Reuse semantic roles and existing component selectors | New raw hex values and one-off type/spacing guesses |
| Keep errors beside the action that caused them        | A distant alert the user cannot see                 |
| Check focus and forced colors                         | Removing every border indiscriminately              |

### Legacy exceptions: do not copy into new UI

The generic `.file-input` and `.accent-option` still include older border/radius rules; current settings scope
overrides them. `.settings-control-row` and old note-thread rules are not the
canonical grouped settings/message recipe. The ≤430px accent grid rule does not
control the newer flex swatches. Old opacity transitions are not a mandate for
new reduced-motion behavior. Leave unrelated cleanup for its own task; use the
preferred scoped patterns when extending the touched surface.

### Change checklist and verification

Before implementation, name the nearest existing component, the roles reused,
and any intentional exception. Afterward inspect normal, hover, focus, selected,
off, disabled, error, loading, empty, and read-only states that can actually occur.
Use long names and real-looking content; verify destructive controls separately.

For CSS/UI changes run `npm run build`, `npm run typecheck`, `npm run lint`,
`npm run format:check`, `git diff --check`, the focused component/behavior tests,
and relevant desktop Playwright journeys. `src/client/theme.test.ts` covers color/focus
contracts. Render Light/Neutral/Dark, desktop reflow, forced colors, and
reduced motion where affected. Add behavior tests for new state/error handling;
do not create tests that merely mirror each CSS literal. Check the full app,
not only the cookbook. Report unverified states honestly.

For a cookbook-only edit, validate its links and scripts, render the changed
specimens/themes, and validate the design skill. No database, release, or package
audit rerun is implied by a documentation-only update.
