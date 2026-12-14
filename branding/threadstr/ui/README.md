# UI cookbook

Open [index.html](index.html) for the interactive visual reference. The normative
rules are in [DESIGN.md](../../../DESIGN.md). This accompanies the logo handoff;
it is not an application route or a new design-system dependency.

The [palette preview](preview.png) shows outgoing messages, picker swatches and Add buttons for all 15 project accents in Light.
Use the theme control in the cookbook to compare them in Neutral and Dark. The six gradients use OKLCH hue interpolation. Graphite, Mist and Linen use dedicated neutral surfaces.

In [Edit](index.html#settings), scroll the fields below Back and Save changes. In the [task dashboard](index.html#task-dashboard), compare the selected branch with a single child, then switch to Chats. Both workspaces keep their selection and expansion state.

In [Messages & composer](index.html#messages), hover over Show more and Show less
to see the text change color and underline over the original bubble. Follow the
glow through both future messages. Try all ten formatting tools, expand the
editor to 12 lines and compare Choose timestamp with the [Chats date filter](index.html#workspace-search).
Turn off file restrictions to try the confirmation for `itinerary.json`.
The example never opens a file, contacts a server or writes a preference.

The [Task status section](index.html#task-status) embeds the approved desktop
prototype. Its messages, picker and filter use the same production styles as the
app. Change a task or combine filters with ⌘/Ctrl-click, then switch the cookbook
theme to compare the same selection. [Standalone prototype](../task-status/index.html)

## View

The page uses relative paths and can be opened locally. For a browser preview
served from the repository root:

```sh
python3 -m http.server 4196 --bind 127.0.0.1 --directory .
```

Then open <http://127.0.0.1:4196/branding/threadstr/ui/>. This static server is for
local documentation review only; stop it when finished. It is unrelated to the
app server and reads no project database.

## What stays live

- `index.html` imports `src/client/styles.css`. Component specimens reuse real
  selectors for fields, checkboxes, swatches, messages, composer, popup, and modal.
- `cookbook.js` reads computed CSS variables to show the active palette. Theme
  switching is page-local; nothing enters localStorage or application state.
- `cookbook.css` styles the documentation navigation/layout. Its few specimen
  placement overrides are for visibility inside the reference, not new product
  standards. The settings specimen omits the full sidebar and workspace gutter;
  the layout diagram and specification explain those separately.
- Sample Save/Archive/Delete/Send actions only demonstrate feedback. Native
  checkboxes/radios, message actions and timestamps, rail shortcuts, Show more,
  focus, and the Create modal can be exercised.
  This is not a replacement for testing the real React workflows.

## Maintain

Update `DESIGN.md` when a shared design rule intentionally changes. Update a
specimen's markup when its production component anatomy changes; CSS/token
changes flow into the reference automatically. Keep the palette values in the
application stylesheet rather than duplicating them here. Keep instructions
discoverable from `AGENTS.md` and `.agents/skills/design/SKILL.md`.

For documentation changes, run Prettier, `node --check` on `cookbook.js` and local
link checks. Render affected specimens in each theme at 1440×900 and 1024×768.
Run `npx playwright test --project=desktop-chromium e2e/cookbook.spec.ts` for the offline controls.
For task status run `npx playwright test --config=branding/threadstr/task-status/playwright.config.ts --project=desktop-chromium`.
Product UI changes also need the app’s focused tests and desktop journeys.

## Verification baseline

On 14 December 2026, the [rounded workspace checks](../../../docs/plans/0043-rounded-workspace.md#verification) covered Light, Neutral and Dark in desktop Chromium at 1440 × 900 and 1024 × 768. They exercised selection and folding in both workspaces, pinned Edit actions, all 15 project accents and the embedded task controls. The cookbook loaded offline without script errors or missing local links.

The lowest sampled text contrast across message colors, links, metadata and label backgrounds was 4.58∶1. These measurements cover the rendered palette in Chromium. Assistive technology and other browsers still need separate evaluation.
