/* global document, window, getComputedStyle, CSS */

const root = document.documentElement;
const accentNames = {
  coral: "Coral",
  amber: "Amber",
  moss: "Moss",
  ocean: "Ocean",
  iris: "Iris",
  slate: "Slate",
  "coral-gradient": "Guava",
  "amber-gradient": "Honey",
  "moss-gradient": "Jade",
  "ocean-gradient": "Lagoon",
  "iris-gradient": "Orchid",
  "slate-gradient": "Periwinkle",
  graphite: "Graphite",
  mist: "Mist",
  linen: "Linen",
};
const accents = Object.keys(accentNames);
const featuredTokens = [
  ["history", "Workspace"],
  ["paper", "Group / participant"],
  ["rail", "Sidebar"],
  ["field", "Composer"],
  ["control", "Icon control"],
  ["hover", "Hover"],
  ["press", "Pressed"],
  ["current", "Selected"],
  ["current-ink", "Selected text"],
  ["current-hover", "Selected hover"],
  ["branch", "Included subthread"],
  ["branch-ink", "Included text"],
  ["guide", "Tree line"],
  ["ink", "Primary text"],
  ["muted", "Secondary text"],
  ["focus", "Control focus"],
  ["button-primary", "Primary action"],
  ["critical", "Critical"],
  ["line", "Structural divider"],
];

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function renderPalette() {
  const styles = getComputedStyle(root);
  const value = (name) => styles.getPropertyValue(`--${name}`).trim();
  const colors = document.querySelector("#cb-colors");
  colors.replaceChildren();
  for (const [name, label] of featuredTokens) {
    const card = element("div", "cb-color");
    const swatch = element("i", "cb-color-sample");
    swatch.style.background = value(name);
    swatch.setAttribute("aria-hidden", "true");
    card.append(
      swatch,
      element("b", "", label),
      element("code", "", `--${name}`),
      element("code", "", value(name)),
    );
    colors.append(card);
  }
  const accentGrid = document.querySelector("#cb-accents");
  accentGrid.replaceChildren();
  const notes = {
    coral: "The glaze samples are ready.",
    amber: "Try the new espresso blend.",
    moss: "Plant the basil this weekend.",
    ocean: "Save this take for the chorus.",
    iris: "Keep the last frame a little longer.",
    slate: "The prototype fits the workbench.",
    graphite: "The cover proof is ready.",
    mist: "Review the first spread.",
    linen: "Keep the paper sample.",
  };
  for (const accent of accents) {
    const item = element("figure");
    item.dataset.accent = accent;
    const message = element(
      "div",
      "message-bubble",
      notes[accent.split("-")[0]],
    );
    const identity = element("span", "accent-swatch cb-identity-sample", "✓");
    identity.setAttribute("aria-hidden", "true");
    const caption = element("figcaption");
    caption.append(
      identity,
      element("b", "", accentNames[accent]),
      element("span", "cb-action-sample send-button", "Add"),
    );
    item.append(message, caption);
    accentGrid.append(item);
  }
  const table = document.querySelector("#cb-all-tokens");
  table.replaceChildren();
  const colorTokens = Array.from(styles)
    .filter(
      (name) =>
        name.startsWith("--") &&
        CSS.supports("color", styles.getPropertyValue(name).trim()),
    )
    .sort();
  for (const name of colorTokens) {
    const row = element("div", "cb-token-row");
    const swatch = element("i");
    const color = styles.getPropertyValue(name).trim();
    swatch.style.background = color;
    swatch.setAttribute("aria-hidden", "true");
    row.append(swatch, element("code", "", name), element("span", "", color));
    table.append(row);
  }
}

const taskExample = document.querySelector(".cb-task-example");
function syncExampleTheme() {
  // Local file previews have opaque origins. Only the theme name crosses the frame.
  const origin =
    window.location.protocol === "file:" ? "*" : window.location.origin;
  taskExample.contentWindow?.postMessage(root.dataset.theme, origin);
}
taskExample.addEventListener("load", syncExampleTheme);
document.querySelectorAll('input[name="theme"]').forEach((input) => {
  input.addEventListener("change", () => {
    root.dataset.theme = input.value;
    syncExampleTheme();
    renderPalette();
  });
});

function swatchOptions(containerId, groupName, selected) {
  const container = document.getElementById(containerId);
  for (const accent of accents) {
    const label = element("label", "accent-option");
    label.dataset.accent = accent;
    label.title = accentNames[accent];
    const input = element("input");
    input.type = "radio";
    input.name = groupName;
    input.value = accent;
    input.checked = accent === selected;
    input.defaultChecked = input.checked;
    input.setAttribute("aria-label", accentNames[accent]);
    const swatch = element("span", "accent-swatch");
    swatch.setAttribute("aria-hidden", "true");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "m20 6-11 11-5-5");
    svg.append(path);
    swatch.append(svg);
    label.append(input, swatch);
    container.append(label);
    input.addEventListener("change", () => {
      container
        .closest("fieldset")
        .querySelector(".accent-selection-name").textContent =
        accentNames[accent];
      const surface = container.closest("[data-accent]");
      if (surface) surface.dataset.accent = accent;
    });
  }
}
swatchOptions("cb-swatch-options", "project-accent", "ocean");
swatchOptions("cb-create-swatches", "create-accent", "coral");

const settingsForm = document.querySelector("#cb-settings-form");
settingsForm.addEventListener("submit", (event) => {
  event.preventDefault();
  document.querySelector("#cb-save-status").textContent =
    "Saved-state preview. No project data was changed.";
});
document.querySelector("#cb-reset").addEventListener("click", () => {
  settingsForm.reset();
  settingsForm.querySelector(".project-edit-fields").scrollTop = 0;
  settingsForm.querySelector(".accent-selection-name").textContent =
    accentNames.ocean;
  settingsForm.closest("[data-accent]").dataset.accent = "ocean";
  document.querySelector("#cb-save-status").textContent = "";
});
document.querySelectorAll("[data-demo-action]").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelector("#cb-action-status").textContent =
      button.dataset.demoAction;
  });
});
document.querySelector("#cb-expand").addEventListener("click", (event) => {
  const button = event.currentTarget;
  const expanded = button.getAttribute("aria-expanded") !== "true";
  button.setAttribute("aria-expanded", String(expanded));
  button.querySelector("span").textContent = expanded
    ? "Show less"
    : "Show more";
  document
    .querySelector("#cb-long-message")
    .classList.toggle("message-body-viewport--collapsed", !expanded);
});
const composer = document.querySelector("#cb-composer");
const message = document.querySelector("#cb-message");
const send = document.querySelector("#cb-send");
const composerSize = document.querySelector("#cb-composer-size");
function fitMessage() {
  const enlarged = composerSize.getAttribute("aria-expanded") === "true";
  message.style.height = "0px";
  const height = enlarged
    ? 312
    : Math.min(216, Math.max(48, message.scrollHeight));
  message.style.maxHeight = height + "px";
  message.style.height = height + "px";
  send.disabled = !message.value.trim();
}
composerSize.addEventListener("click", () => {
  const expanded = composerSize.getAttribute("aria-expanded") !== "true";
  composerSize.setAttribute("aria-expanded", String(expanded));
  composerSize.setAttribute(
    "aria-label",
    expanded ? "Collapse composer" : "Expand composer",
  );
  composerSize
    .querySelector("path")
    .setAttribute(
      "d",
      expanded
        ? "m5 3 7 5.5L19 3M5 21l7-5.5 7 5.5"
        : "m5 9 7-6 7 6M5 15l7 6 7-6",
    );
  fitMessage();
  message.focus();
});
message.addEventListener("input", fitMessage);
const format = document.querySelector("#cb-format");
const toggleFormat = document.querySelector("#cb-markdown");
toggleFormat.addEventListener("click", () => {
  format.hidden = !format.hidden;
  toggleFormat.setAttribute("aria-expanded", String(!format.hidden));
  toggleFormat.setAttribute(
    "aria-label",
    format.hidden ? "Show Markdown assistance" : "Hide Markdown assistance",
  );
});
composer.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || format.hidden) return;
  toggleFormat.click();
  message.focus();
});
for (const tool of format.querySelectorAll("button")) {
  const label = tool.getAttribute("aria-label");
  const { syntax, shortcut } = tool.dataset;
  tool.title = [label, syntax, shortcut].filter(Boolean).join(" · ");
  const hint = () => {
    format.querySelector("strong").textContent = label;
    format.querySelector("code").textContent = syntax;
    format.querySelector(".markdown-tool-hint span").textContent =
      shortcut ?? "";
  };
  tool.addEventListener("mouseenter", hint);
  tool.addEventListener("focus", hint);
  tool.addEventListener("click", () => {
    const start = message.selectionStart;
    const selected = message.value.slice(start, message.selectionEnd);
    const line = start && message.value[start - 1] !== "\n" ? "\n" : "";
    const samples = {
      "cb-md-bold": ["**", "**"],
      "cb-md-italic": ["*", "*"],
      "cb-md-link": ["[", "](url)", "label"],
      "cb-md-quote": [line + "> ", ""],
      "cb-md-bulleted-list": [line + "- ", ""],
      "cb-md-numbered-list": [line + "1. ", ""],
      "cb-md-checklist": [line + "- [ ] ", ""],
      "cb-inline": ["`", "`"],
      "cb-block": [line + "```\n", "\n```\n"],
      "cb-md-table": [
        line + "| ",
        " | Header |\n| --- | --- |\n| Cell | Cell |\n",
        "Header",
      ],
    };
    const [before, after, placeholder = ""] = samples[tool.id];
    const content = selected || placeholder;
    message.setRangeText(before + content + after);
    message.setSelectionRange(
      start + before.length,
      start + before.length + content.length,
    );
    fitMessage();
    message.focus();
  });
}
composer.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!message.value.trim()) return;
  composer.dataset.sendFeedback = "preview";
  document.querySelector("#cb-send-status").textContent =
    "Submission feedback preview. This pulse does not confirm persistence.";
});
composer.addEventListener("animationend", () => {
  delete composer.dataset.sendFeedback;
});
document.querySelector("#cb-focus-demo").addEventListener("click", () => {
  document.querySelector("#cb-focus-field").focus();
});
const dialog = document.querySelector("#cb-create-dialog");
document.querySelector("#cb-dialog-open").addEventListener("click", () => {
  dialog.showModal();
});
document.querySelector("#cb-rail-create").addEventListener("click", () => {
  dialog.showModal();
});
renderPalette();

const railRow = document.querySelector('[data-project-row="navigation"]');
const railStrip = railRow.querySelector(".project-shortcuts");
const disclosure = railRow.querySelector(".project-shortcuts-disclosure");
const alertButton = railStrip.querySelector('[data-project-action="alert"]');

let inputMethod = "keyboard";
document.addEventListener(
  "pointerdown",
  (event) => {
    inputMethod = event.pointerType;
  },
  true,
);
document.addEventListener(
  "keydown",
  () => {
    inputMethod = "keyboard";
  },
  true,
);

function showShortcuts(open) {
  railRow.dataset.shortcutsOpen = String(open);
  railStrip.hidden = !open;
  disclosure.setAttribute("aria-expanded", String(open));
  const icon =
    alertButton.getAttribute("aria-pressed") === "true" && !open
      ? alertButton.firstElementChild
      : document.querySelector("#cb-message-actions [aria-haspopup] svg");
  disclosure.replaceChildren(icon.cloneNode(true));
}
railRow.addEventListener("pointerenter", (event) => {
  if (event.pointerType === "mouse") showShortcuts(true);
});
railRow.addEventListener("pointerleave", (event) => {
  if (
    event.pointerType === "mouse" &&
    !(inputMethod === "keyboard" && railRow.contains(document.activeElement))
  ) {
    showShortcuts(false);
  }
});
railRow.querySelector(".project-item").addEventListener("focus", () => {
  if (inputMethod === "keyboard") showShortcuts(true);
});
railRow.addEventListener("focusout", (event) => {
  if (event.relatedTarget && !railRow.contains(event.relatedTarget))
    showShortcuts(false);
});
document.addEventListener("pointerdown", (event) => {
  if (!railStrip.hidden && !railRow.contains(event.target))
    showShortcuts(false);
});
railRow.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    railRow.querySelector(".project-item").focus();
    showShortcuts(false);
  }
});
disclosure.addEventListener("click", () => {
  const opening = railStrip.hidden;
  showShortcuts(opening);
  if (opening) alertButton.focus();
});
railStrip.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  if (button.hasAttribute("aria-pressed")) {
    button.setAttribute(
      "aria-pressed",
      String(button.getAttribute("aria-pressed") !== "true"),
    );
    if (button === alertButton) {
      alertButton.firstElementChild.className =
        button.getAttribute("aria-pressed") === "true"
          ? "attention-dot attention-dot--today"
          : "attention-dot attention-dot--earlier";
    }
  }
});

const conversation = document.querySelector(".cb-conversation");
document
  .querySelector("#cb-message-time")
  .addEventListener("change", (event) => {
    conversation.dataset.messageTime = event.target.checked
      ? "always"
      : "on-interaction";
  });
conversation.querySelectorAll(".message-row").forEach((row) => {
  row.tabIndex = -1;
  row.addEventListener("pointerup", (event) => {
    const touch = event.pointerType === "touch";
    conversation.toggleAttribute("data-touch-interaction", touch);
    if (touch && !event.target.closest("button, input")) row.focus();
  });
});
const toolbar = document.querySelector("#cb-message-actions");
const messageRow = toolbar.closest(".message-row");
const actions = toolbar.querySelectorAll(".message-action");
function showPopup(trigger, open) {
  const popup = document.getElementById(trigger.getAttribute("aria-controls"));
  popup.hidden = !open;
  trigger.setAttribute("aria-expanded", String(open));
  const container = trigger.parentElement;
  container.classList.toggle("message-popup--open", open);
  if (open) {
    const bounds = popup.getBoundingClientRect();
    container.style.setProperty(
      "--popup-gap-left",
      `${bounds.left - trigger.getBoundingClientRect().left}px`,
    );
    container.style.setProperty("--popup-gap-width", `${bounds.width}px`);
  }
}
let popupMethod;
actions.forEach((trigger) => {
  trigger.addEventListener("click", () => {
    popupMethod = inputMethod;
    const open = trigger.getAttribute("aria-expanded") !== "true";
    actions.forEach((button) => showPopup(button, open && button === trigger));
    if (open && trigger.hasAttribute("aria-haspopup")) {
      toolbar.querySelector('[role="menuitem"]').focus();
    }
  });
});
messageRow.addEventListener("pointerleave", (event) => {
  if (event.pointerType === "mouse" && popupMethod === "mouse") {
    actions.forEach((trigger) => showPopup(trigger, false));
  }
});
function closeOutside(event) {
  if (event.type === "focusin" && event.target === messageRow) return;
  if (!toolbar.contains(event.target))
    actions.forEach((trigger) => showPopup(trigger, false));
}
document.addEventListener("pointerdown", closeOutside);
document.addEventListener("focusin", closeOutside);
toolbar.addEventListener("keydown", (event) => {
  popupMethod = "keyboard";
  const trigger = toolbar.querySelector('[aria-expanded="true"]');
  if (!trigger) return;
  if (event.key === "Escape") {
    showPopup(trigger, false);
    trigger.focus();
  } else if (event.target.matches('[role="menuitem"]')) {
    const items = [...toolbar.querySelectorAll('[role="menuitem"]')];
    const index = items.indexOf(event.target);
    const next = {
      Home: 0,
      End: items.length - 1,
      ArrowUp: (index + items.length - 1) % items.length,
      ArrowDown: (index + 1) % items.length,
    }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      items[next].focus();
    }
  }
});
toolbar.querySelector('[role="menu"]').addEventListener("click", (event) => {
  const item = event.target.closest('[role="menuitem"]');
  if (!item) return;
  document.querySelector("#cb-message-status").textContent =
    `${item.textContent} — specimen only.`;
  const trigger = toolbar.querySelector("[aria-haspopup]");
  showPopup(trigger, false);
  if (item.hasAttribute("data-select-specimen")) startSelectionSpecimen();
  else trigger.focus();
});

const selection = document.querySelector("#message-selection");
const exportView = selection.querySelector("#cb-export");
const selectedHistory = selection.querySelector("#cb-selection-history");
const destinationView = selection.querySelector("#cb-selection-picker");
const destinationForm = selection.querySelector("form");
const destinationList = destinationForm.querySelector("ul");
const destinationSearch = destinationForm.querySelector('[type="search"]');
const destinationSubmit = destinationForm.querySelector('[type="submit"]');
const destinationNames = [
  ["Product launch", ["Checklist", "Design"]],
  ["Delivery notes", []],
];
let chosenDestination = "";
const expandedProjects = new Map();
for (const [project, children] of destinationNames) {
  for (const name of [project, ...children]) {
    const child = name !== project;
    const row = element(
      "li",
      "project-row" + (child ? " project-row--subthread" : ""),
    );
    row.dataset.accent = "ocean";
    row.dataset.project = project;
    const label = child ? project + " / " + name : project;
    const button = element("button", "project-item");
    button.type = "button";
    button.setAttribute("aria-label", label);
    const content = element("span", "project-item-copy");
    content.append(element("strong", "", name));
    button.append(content);
    row.append(button);
    destinationList.append(row);
    button.addEventListener("click", () => {
      if (!child && children.length)
        expandedProjects.set(
          project,
          chosenDestination !== project ||
            button.getAttribute("aria-expanded") !== "true",
        );
      chosenDestination = label;
      updateDestinationSpecimen();
    });
  }
}
function updateDestinationSpecimen() {
  const query = destinationSearch.value.trim().toLocaleLowerCase();
  let visible = false;
  let selectedVisible = false;
  for (const row of destinationList.children) {
    const project = row.dataset.project;
    const button = row.querySelector("button");
    const name = button.getAttribute("aria-label");
    const children = destinationNames.find(([title]) => title === project)[1];
    const matchesChild = children.some((child) =>
      (project + " / " + child).toLocaleLowerCase().includes(query),
    );
    const expanded =
      expandedProjects.get(project) ??
      (Boolean(query) || chosenDestination.startsWith(project + " / "));
    const matches = name.toLocaleLowerCase().includes(query);
    row.hidden =
      name === project ? !matches && !matchesChild : !matches || !expanded;
    if (name === project && matchesChild)
      button.setAttribute("aria-expanded", String(expanded));
    else button.removeAttribute("aria-expanded");
    const selected = chosenDestination === name;
    row.classList.toggle("project-row--active", selected);
    button.setAttribute("aria-pressed", String(selected));
    if (!row.hidden) {
      visible = true;
      if (selected) selectedVisible = true;
    }
  }
  destinationForm.querySelector(".field-help").hidden = visible;
  destinationSubmit.disabled = !selectedVisible;
}
destinationSearch.addEventListener("input", () => {
  expandedProjects.clear();
  updateDestinationSpecimen();
});
const selectionStatus = selection.querySelector("#cb-selection-status");
const selectionCount = selection.querySelector("#cb-selection-count");
const choices = [...selectedHistory.querySelectorAll('input[type="checkbox"]')];
let batchCommand = "";
let rangeAnchor = 0;
function updateSelectionSpecimen() {
  const count = choices.filter((choice) => choice.checked).length;
  const deleting = batchCommand === "Delete";
  for (const choice of choices) {
    choice.closest(".message-row").dataset.selected = String(choice.checked);
    choice.disabled = deleting;
  }
  const amount = count + (count === 1 ? " message" : " messages");
  for (const action of selectedHistory.querySelectorAll("button[data-batch]")) {
    action.disabled =
      ["Copy", "Move", "Export", "Delete"].includes(action.dataset.batch) &&
      count === 0;
    action.hidden =
      deleting &&
      ["all", "Copy", "Move", "Export"].includes(action.dataset.batch);
    if (action.dataset.batch === "Delete")
      action.textContent = deleting ? "Delete " + amount : "Delete";
  }
  selectionCount.textContent = deleting
    ? "Delete " + amount + " from Website?"
    : count + " selected";
  return amount;
}
for (const [index, choice] of choices.entries()) {
  function pickRange() {
    for (const member of choices.slice(
      Math.min(index, rangeAnchor),
      Math.max(index, rangeAnchor) + 1,
    ))
      member.checked = true;
  }
  choice.addEventListener("click", (event) => {
    if (event.shiftKey) pickRange();
    else rangeAnchor = index;
    selectionStatus.textContent = "";
    updateSelectionSpecimen();
  });
  choice.addEventListener("keydown", (event) => {
    if (event.key !== " " || !event.shiftKey) return;
    event.preventDefault();
    pickRange();
    updateSelectionSpecimen();
  });
  choice.closest(".message-row").addEventListener("click", (event) => {
    if (choice.disabled || !event.shiftKey || event.target.closest("label"))
      return;
    pickRange();
    updateSelectionSpecimen();
  });
}
selection.addEventListener("click", (event) => {
  const action = event.target.closest("[data-batch]")?.dataset.batch;
  if (!action) return;
  selectionStatus.textContent = "";
  if (action === "back" || action === "cancel") {
    selectedHistory.hidden = false;
    destinationView.hidden = true;
    exportView.hidden = true;
    if (action === "cancel" && batchCommand !== "Delete")
      choices.forEach((choice) => {
        choice.checked = false;
      });
    batchCommand = "";
    updateSelectionSpecimen();
    choices[0].focus();
  } else if (action === "Export") {
    const selected = choices.filter((choice) => choice.checked);
    const count = selected.length;
    if (!count) return;
    selectedHistory.hidden = true;
    exportView.hidden = false;
    exportView.querySelector("h3").textContent =
      "Export " + count + (count === 1 ? " message" : " messages");
    const entries = selected.map((choice) => {
      const row = choice.closest(".message-row");
      const index = choices.indexOf(choice);
      const sender =
        row.querySelector(".message-sender")?.textContent || "Notebook owner";
      return (
        "**09:1" +
        index +
        " · " +
        sender +
        "**\n\n" +
        row.querySelector(".note-body").textContent.trim()
      );
    });
    exportView.querySelector("pre").textContent =
      "# Website\n\n" +
      count +
      " selected message" +
      (count === 1 ? "" : "s") +
      " · Times in Europe/London\n\n## 16 November 2026\n\n" +
      entries.join("\n\n") +
      "\n";
    exportView.querySelector("button").focus();
  } else if (action === "all") {
    for (const choice of choices) choice.checked = true;
    updateSelectionSpecimen();
  } else if (action === "Delete") {
    if (batchCommand === "Delete") {
      selectionStatus.textContent = "Deletion confirmed in this specimen.";
      batchCommand = "";
    } else batchCommand = "Delete";
    updateSelectionSpecimen();
  } else {
    batchCommand = action;
    const title = action + " " + updateSelectionSpecimen();
    selectedHistory.hidden = true;
    destinationView.hidden = false;
    destinationForm.reset();
    chosenDestination = "";
    expandedProjects.clear();
    updateDestinationSpecimen();
    destinationForm.querySelector("h3").textContent = title;
    destinationSubmit.textContent = title;
    destinationSearch.focus();
  }
});
destinationForm.addEventListener("submit", (event) => {
  event.preventDefault();
  destinationForm.querySelector("[data-batch=back]").click();
  selectionStatus.textContent = "Selected " + chosenDestination + ".";
});
function startSelectionSpecimen() {
  selectedHistory.hidden = false;
  destinationView.hidden = true;
  batchCommand = "";
  selection.scrollIntoView();
  choices[0].checked = true;
  rangeAnchor = 0;
  updateSelectionSpecimen();
  choices[0].focus();
}

let destinationTimer;
document.getElementById("cb-open-history").addEventListener("click", () => {
  const row = document.getElementById("cb-search-destination");
  row.focus();
  window.clearTimeout(destinationTimer);
  row.removeAttribute("data-search-destination");
  void row.offsetWidth;
  row.setAttribute("data-search-destination", "");
  destinationTimer = window.setTimeout(
    () => row.removeAttribute("data-search-destination"),
    900,
  );
});

// The calendar changes only the sample's label. It never saves a draft or searches projects.
function setupDatesPreview() {
  const panel = document.querySelector("#cb-calendar");
  const grid = panel.querySelector(".days");
  const [first, last] = panel.querySelectorAll(".dates-pair button");
  const time = panel.querySelector("input");
  const [previous, next] = panel.querySelectorAll(".month-bar button");
  const [cancel, apply] = panel.querySelectorAll(".date-actions button");
  const rail = document.querySelector("#workspace-search");
  const empty = rail.querySelector(".rail-calendar");
  const pill = rail.querySelector(".selection");
  const date = (
    value,
    options = { month: "short", day: "numeric", year: "numeric" },
  ) => new Date(value).toLocaleDateString("en-US", options);
  const today = new Date().setHours(12, 0, 0, 0);

  function open(trigger, single, saved, commit) {
    const controller = new window.AbortController();
    const options = { signal: controller.signal };
    let from = saved?.from ?? (single ? today : undefined);
    let to = saved?.to;
    let cursor = from ?? today;
    let editingEnd = false;
    panel.setAttribute(
      "aria-label",
      single ? "Choose timestamp" : "Filter by message date",
    );
    first.querySelector("span").textContent = single ? "Date" : "From";
    last.hidden = single;
    time.parentElement.hidden = !single;
    time.value = saved?.time ?? new Date().toTimeString().slice(0, 5);
    const valid = () => {
      apply.disabled = single ? !time.validity.valid : !to;
    };
    function place() {
      const box = trigger.getBoundingClientRect();
      panel.style.top = single ? "auto" : box.bottom + 7 + "px";
      panel.style.bottom = single
        ? window.innerHeight - box.top + 8 + "px"
        : "auto";
      panel.style.maxHeight =
        Math.max(0, (single ? box.top : window.innerHeight - box.bottom) - 16) +
        "px";
      const left = single
        ? box.left
        : trigger.closest(".rail-tools").getBoundingClientRect().left;
      panel.style.left =
        Math.max(8, Math.min(left, window.innerWidth - panel.offsetWidth - 8)) +
        "px";
    }
    function draw(focus) {
      const current = new Date(cursor);
      const day = (n) =>
        new Date(current.getFullYear(), current.getMonth(), n, 12).getTime();
      const offset = (new Date(day(1)).getDay() + 6) % 7;
      const month = date(cursor, { month: "long", year: "numeric" });
      panel.querySelector(".month-bar strong").textContent = month;
      grid.setAttribute("aria-label", month);
      first.querySelector("strong").textContent = from
        ? date(from)
        : "Select date";
      last.querySelector("strong").textContent = to ? date(to) : "Select date";
      first.setAttribute("aria-pressed", String(!editingEnd));
      last.disabled = !from;
      last.setAttribute("aria-pressed", String(editingEnd));
      grid.replaceChildren();
      for (const label of ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]) {
        const weekday = document.createElement("span");
        weekday.className = "weekday";
        weekday.textContent = label;
        weekday.setAttribute("aria-hidden", "true");
        grid.append(weekday);
      }
      const count = new Date(
        current.getFullYear(),
        current.getMonth() + 1,
        0,
      ).getDate();
      for (
        let i = 1 - offset;
        i <= Math.ceil((count + offset) / 7) * 7 - offset;
        i++
      ) {
        const value = day(i);
        const cell = document.createElement("div");
        cell.className = "day";
        const selected = value >= from && value <= (to ?? from);
        cell.toggleAttribute("data-fill", selected);
        cell.toggleAttribute("data-start", value === from);
        cell.toggleAttribute("data-end", value === (to ?? from));
        const button = document.createElement("button");
        button.textContent = new Date(value).getDate();
        button.tabIndex = value === cursor ? 0 : -1;
        button.setAttribute(
          "aria-label",
          date(value, { month: "long", day: "numeric", year: "numeric" }),
        );
        button.setAttribute("aria-pressed", String(selected));
        if (value === today) button.setAttribute("aria-current", "date");
        button.toggleAttribute("data-away", i < 1 || i > count);
        button.toggleAttribute("data-endpoint", value === from || value === to);
        button.onclick = () => {
          cursor = value;
          if (!single && editingEnd && value >= from) {
            to = value;
            editingEnd = false;
          } else {
            from = value;
            to = undefined;
            editingEnd = !single;
          }
          draw(true);
        };
        cell.append(button);
        grid.append(cell);
      }
      valid();
      if (focus)
        grid.querySelector('[tabindex="0"]').focus({ preventScroll: true });
    }
    function move(amount, months, focus) {
      const nextDay = new Date(cursor);
      if (months) {
        const limit = new Date(
          nextDay.getFullYear(),
          nextDay.getMonth() + amount + 1,
          0,
        ).getDate();
        nextDay.setMonth(
          nextDay.getMonth() + amount,
          Math.min(limit, nextDay.getDate()),
        );
      } else nextDay.setDate(nextDay.getDate() + amount);
      cursor = nextDay.getTime();
      draw(focus);
    }
    grid.onkeydown = (event) => {
      const step = {
        ArrowUp: -7,
        ArrowDown: 7,
        ArrowLeft: -1,
        ArrowRight: 1,
        PageUp: -1,
        PageDown: 1,
      }[event.key];
      if (!step) return;
      event.preventDefault();
      move(step, event.key.startsWith("Page"), true);
    };
    previous.onclick = () => move(-1, true, false);
    next.onclick = () => move(1, true, false);
    first.onclick = () => {
      editingEnd = false;
      cursor = from ?? today;
      draw(true);
    };
    last.onclick = () => {
      editingEnd = true;
      cursor = to ?? from;
      draw(true);
    };
    time.oninput = valid;
    cancel.onclick = () => {
      panel.hidePopover();
      trigger.focus();
    };
    apply.onclick = () => {
      panel.hidePopover();
      commit({ from, to, time: time.value });
    };
    trigger.setAttribute("aria-expanded", "true");
    panel.addEventListener(
      "beforetoggle",
      (event) => {
        if (event.newState === "closed") {
          trigger.setAttribute("aria-expanded", "false");
          controller.abort();
        }
      },
      options,
    );
    window.addEventListener("resize", place, options);
    window.addEventListener("scroll", place, options);
    if (single && trigger.getBoundingClientRect().top < 450)
      trigger.scrollIntoView({ block: "end", behavior: "instant" });
    panel.showPopover({ source: trigger });
    draw(true);
    place();
  }

  for (const host of document.querySelectorAll(
    "#workspace-search .rail-tools, #cb-composer .composer-date",
  )) {
    const single = host.classList.contains("composer-date");
    let saved = host.querySelector(".selection")
      ? {
          from: new Date(2026, 11, 7, 12).getTime(),
          to: new Date(2026, 11, 11, 12).getTime(),
        }
      : undefined;
    const slot = host.querySelector(".search-tools") ?? host;
    if (!slot.querySelector(".rail-calendar"))
      slot.append(empty.cloneNode(true));
    if (!host.querySelector(".selection")) host.append(pill.cloneNode(true));
    const icon = host.querySelector(".rail-calendar");
    const active = host.querySelector(".selection");
    const change = active.querySelector(".change-range");
    const clear = active.querySelector(".drop-range");
    if (single) {
      active
        .querySelector('[role="group"]')
        .setAttribute("aria-label", "Active timestamp");
      clear.setAttribute("aria-label", "Clear timestamp");
    }
    function render(value, focus = true) {
      saved = value;
      host.dataset.dates = String(!!value);
      active.hidden = !value;
      icon.hidden = !!value;
      if (value) {
        const short = { month: "short", day: "numeric" };
        if (new Date(value.from).getFullYear() !== new Date().getFullYear())
          short.year = "numeric";
        const label = single
          ? date(value.from, short) + " · " + value.time
          : new Intl.DateTimeFormat("en-US", short).formatRange(
              value.from,
              value.to,
            );
        change.querySelector("span").textContent = label;
        change.setAttribute(
          "aria-label",
          (single ? "Change timestamp, " : "Change date filter, ") + label,
        );
      }
      if (focus) (value ? change : icon).focus();
    }
    for (const trigger of [icon, change]) {
      trigger.setAttribute("aria-expanded", "false");
      trigger.setAttribute("aria-haspopup", "dialog");
      trigger.popoverTargetElement = panel;
      trigger.onclick = (event) => {
        event.preventDefault();
        if (trigger.getAttribute("aria-expanded") === "true")
          panel.hidePopover();
        else open(trigger, single, saved, render);
      };
    }
    clear.onclick = () => render();
    render(saved, false);
  }
}
setupDatesPreview();

function setupFileOpeningPreview() {
  const setting = document.querySelector("#cb-file-types");
  const open = document.querySelector("#cb-open-file");
  const reason = document.querySelector("#cb-file-reason");
  const blocked = reason.textContent;
  const confirm = document.querySelector("#cb-confirm-file");
  const feedback = document.querySelector("#cb-message-status");
  function refresh() {
    open.disabled = setting.checked;
    reason.classList.toggle("attachment-status--warning", setting.checked);
    reason.textContent = setting.checked ? blocked : "4 KB · Nov 17, 10:30 AM";
    feedback.textContent = "";
  }
  setting.addEventListener("change", refresh);
  refresh();
  open.addEventListener("click", () => {
    confirm.returnValue = "";
    confirm.showModal();
  });
  confirm.addEventListener("close", () => {
    feedback.textContent =
      confirm.returnValue === "confirm"
        ? "Preview complete. No file opened."
        : "";
  });
  document.querySelector("#cb-show-file").addEventListener("click", () => {
    feedback.textContent =
      "Preview only. The app would show the file in its folder.";
  });
}
setupFileOpeningPreview();

const pictureViewer = document.querySelector("#cb-picture-viewer");
function setupDashboardSpecimen() {
  const frame = document.querySelector(".cb-dashboard-frame");
  const board = frame.querySelector(".task-dashboard");
  const lanes = board.querySelector(".board-lanes");
  const track = frame.querySelector(".workspace-switch-track");
  const destinations = [...track.querySelectorAll("button")];
  const tree = frame.querySelector("#cb-workspace-tree");
  const rows = [...tree.querySelectorAll("[data-project-row]")];
  const projects = rows.filter(
    (row) => !row.classList.contains("project-row--subthread"),
  );
  const chats = new Map(
    rows.map((row, index) => [
      row.dataset.projectRow,
      {
        id: row.dataset.projectRow,
        root: row.dataset.parent || row.dataset.projectRow,
        name: row.querySelector("strong").textContent,
        accent: row.dataset.accent,
        index,
      },
    ]),
  );
  const messages = [
    ...document.querySelector("#cb-board-messages").content.children,
  ];
  const options = frame.querySelector("#cb-board-view");
  const sort = frame.querySelector(".board-sort");
  const sortTrigger = sort.querySelector("button");
  const sortOptions = sort.querySelector(".board-sort-options");
  const viewTrigger = frame.querySelector(".board-view button");
  const clear = frame.querySelector(".board-clear-scope");
  const chatPane = frame.querySelector("#cb-dashboard-chat");
  const settings = frame.querySelector("#cb-dashboard-settings");
  const history = chatPane.querySelector(".cb-source-history");
  const names = { todo: "To do", in_progress: "In progress", done: "Done" };
  const glyphs = {
    todo: "cb-task-todo",
    in_progress: "cb-task-progress",
    done: "cb-task-done",
  };
  const fields = Object.fromEntries(
    [...options.elements].map((input) => [input.name, input]),
  );
  let mode = "dashboard",
    activeChat = "navigation",
    scope = "website";
  const expanded = { dashboard: true, projects: true };
  let sorting = "default",
    reverse = false,
    done = false;
  let sourceMessage = null;
  let removedChat = null;
  function icon(id, className) {
    const namespace = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(namespace, "svg"),
      use = document.createElementNS(namespace, "use");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", className);
    use.setAttribute("href", "#" + id);
    svg.append(use);
    return svg;
  }
  function setMode(next) {
    mode = next;
    const dashboard = mode === "dashboard";
    frame.dataset.workspace = mode;
    const index = ["dashboard", "projects", "settings"].indexOf(mode);
    track.style.setProperty("--destination-index", index);
    destinations.forEach((btn, i) => {
      if (index === i) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    });
    frame.querySelector(".workspace-base").inert = dashboard;
    frame.querySelector(".dashboard-layer").inert = !dashboard;
    chatPane.hidden = mode === "settings";
    settings.hidden = mode !== "settings";
    frame.querySelector("#cb-settings-rail").hidden = mode !== "settings";
    frame.querySelector("#cb-rail-create").hidden = mode === "settings";
    frame.querySelector("#cb-tree-list").hidden = mode === "settings";
    frame.querySelector("#cb-toggle-tree").hidden = mode === "settings";
    if (mode === "settings")
      frame.querySelector(
        'input[name="workspace-theme"][value="' + root.dataset.theme + '"]',
      ).checked = true;
    refreshTree();
    if (mode === "projects") renderChat();
  }
  function refreshTree() {
    for (const row of rows) {
      const chat = chats.get(row.dataset.projectRow);
      const selected = chat.id === (mode === "dashboard" ? scope : activeChat);
      const child = chat.root !== chat.id;
      row.hidden = chat.id === removedChat || (child && !expanded[mode]);
      if (child && !row.hidden)
        row.dataset.branch =
          mode === "dashboard" && scope === chat.root ? "included" : "child";
      else delete row.dataset.branch;
      row.classList.toggle("project-row--active", selected);
      const button = row.querySelector(".project-item");
      if (row.dataset.branch === "included")
        button.setAttribute(
          "aria-description",
          "Included in the selected project",
        );
      else button.removeAttribute("aria-description");
      if (selected) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
      if (chat.id === "website")
        button.setAttribute("aria-expanded", String(expanded[mode]));
    }
  }
  function renderChat() {
    const owner = chats.get(activeChat),
      project = chats.get(owner.root);
    chatPane.querySelector("h3").textContent =
      owner.id === project.id
        ? project.name
        : project.name + " / " + owner.name;
    history.replaceChildren();
    for (const message of messages.filter(
      (note) => note.dataset.chat === activeChat,
    )) {
      const bubble = element("article", "message-bubble");
      bubble.dataset.accent = project.accent;
      bubble.dataset.message = message.dataset.id;
      bubble.tabIndex = -1;
      const body = element("div", "note-body");
      body.append(message.cloneNode(true));
      const date = element("time", "message-time", message.dataset.created);
      date.dateTime = message.dataset.created;
      bubble.append(body, date);
      history.append(bubble);
    }
  }
  function openMessage(note) {
    activeChat = note.dataset.chat;
    sourceMessage = note.dataset.id;
    if (chats.get(activeChat).root !== activeChat) expanded.projects = true;
    setPanel();
    setMode("projects");
    history
      .querySelector('[data-message="' + sourceMessage + '"]')
      .focus({ preventScroll: true });
  }
  function card(note) {
    const owner = chats.get(note.dataset.chat),
      project = chats.get(owner.root);
    const main = owner.id === project.id,
      status = note.dataset.status;
    const fullPath = project.name + " / " + (main ? "Main" : owner.name);
    const article = element("article", "board-card"),
      action = element("button", "board-card-source");
    article.dataset.accent = project.accent;
    action.type = "button";
    action.dataset.source = note.dataset.id;
    action.setAttribute(
      "aria-label",
      "Open message in " + fullPath + ": " + note.textContent,
    );
    action.addEventListener("click", () => openMessage(note));
    const excerpt = element("div", "board-card-excerpt note-body");
    excerpt.append(note.cloneNode(true));
    article.append(action, excerpt);
    const path = fields.grouped.checked
      ? !main && !fields.subthreads.checked
        ? owner.name
        : ""
      : fullPath;
    if (path) article.append(element("span", "board-card-path", path));
    const marks = element("div", "message-labels board-card-marks");
    const zone = element("span", "task-status-zone"),
      mark = element(
        "span",
        "message-label task-status-summary task-status-static",
      );
    zone.dataset.placement = "message";
    mark.title = names[status];
    mark.append(
      icon(glyphs[status], "task-status-glyph"),
      element("span", "visually-hidden", names[status]),
    );
    zone.append(mark);
    marks.append(zone);
    if (note.hasAttribute("data-attention")) {
      const attention = element(
        "span",
        "message-label message-label--icon-only",
      );
      attention.append(
        element("span", "attention-dot attention-dot--today"),
        element("span", "visually-hidden", "Attention"),
      );
      marks.append(attention);
    }
    article.append(marks);
    return article;
  }
  function heading(status, count) {
    const h = element("h4", "board-lane-title"),
      part = status === "done" ? element("button", "board-done-toggle") : h;
    part.append(
      icon(glyphs[status], "task-status-glyph"),
      names[status],
      element("span", "history-filter-count", String(count)),
    );
    if (part !== h) {
      part.type = "button";
      part.setAttribute("aria-expanded", String(done));
      part.append(
        icon(
          done ? "cb-board-open-icon" : "cb-board-folded-icon",
          "board-tool-icon",
        ),
      );
      part.addEventListener("click", () => {
        done = !done;
        renderBoard();
        lanes
          .querySelector(".board-done-toggle")
          .focus({ preventScroll: true });
      });
      h.append(part);
    }
    return h;
  }
  function renderBoard() {
    const filtered = messages.filter(
      (note) =>
        note.dataset.chat !== removedChat &&
        (!scope ||
          note.dataset.chat === scope ||
          chats.get(note.dataset.chat).root === scope),
    );
    filtered.sort((a, b) => {
      const defaultOrder =
        chats.get(a.dataset.chat).index - chats.get(b.dataset.chat).index ||
        a.dataset.created.localeCompare(b.dataset.created);
      let priority = 0;
      if (sorting === "attention")
        priority =
          Number(b.hasAttribute("data-attention")) -
          Number(a.hasAttribute("data-attention"));
      if (sorting === "date")
        priority = b.dataset.created.localeCompare(a.dataset.created);
      return (reverse ? -priority : priority) || defaultOrder;
    });
    const grouped = fields.grouped.checked,
      nested = grouped && fields.subthreads.checked;
    board.toggleAttribute("data-compact", fields.compact.checked);
    options.querySelector(".board-subthreads-option").hidden = !grouped;
    clear.hidden = scope === null;
    if (scope)
      clear.title =
        "Show all threads (currently " + chats.get(scope).name + ")";
    const line = board.querySelector(".scope-line");
    line.hidden = scope === null;
    if (scope) {
      const selected = chats.get(scope);
      const count = rows.filter(
        (row) =>
          row.dataset.parent === scope &&
          row.dataset.projectRow !== removedChat,
      ).length;
      line.querySelector("strong").textContent = chats.get(selected.root).name;
      line.lastElementChild.textContent =
        selected.id !== selected.root
          ? selected.name
          : count
            ? "Main + " + count + (count === 1 ? " subthread" : " subthreads")
            : "Main";
    }
    lanes.toggleAttribute("data-grouped", grouped);
    lanes.toggleAttribute("data-done-open", done);
    lanes.replaceChildren();
    const headings = element("div", "board-group-headings");
    for (const status of Object.keys(names)) {
      const items = filtered.filter((note) => note.dataset.status === status);
      const h = heading(status, items.length);
      if (grouped) {
        headings.append(h);
        continue;
      }
      const lane = element("section", "board-lane");
      lane.dataset.lane = status;
      const list = element("div", "board-lane-list");
      if (status !== "done" || done) list.append(...items.map(card));
      lane.append(h, list);
      lanes.append(lane);
    }
    if (!grouped) return;
    lanes.append(headings);
    for (const row of projects) {
      const project = chats.get(row.dataset.projectRow);
      const items = filtered.filter(
        (note) => chats.get(note.dataset.chat).root === project.id,
      );
      if (!items.length) continue;
      const group = element("section", "board-project");
      group.dataset.accent = project.accent;
      group.append(element("h5", "board-project-title", project.name));
      const owners = nested
        ? [...chats.values()].filter(
            (chat) =>
              chat.root === project.id &&
              items.some((note) => note.dataset.chat === chat.id),
          )
        : [project];
      for (const owner of owners) {
        const parent = nested ? element("section", "board-owner") : group;
        if (nested) {
          parent.append(
            element(
              "h6",
              "board-owner-title",
              owner.id === project.id ? "Main" : owner.name,
            ),
          );
          group.append(parent);
        }
        const cells = element("div", "board-project-cells");
        for (const status of Object.keys(names)) {
          const cell = element("section", "board-cell");
          cell.dataset.lane = status;
          const matches = items.filter(
            (note) =>
              note.dataset.status === status &&
              (!nested || note.dataset.chat === owner.id),
          );
          cell.append(
            element(
              "div",
              "board-cell-title",
              names[status] + " " + matches.length,
            ),
          );
          if (status === "done" && !done)
            cell.append(
              element("span", "board-folded-count", String(matches.length)),
            );
          else cell.append(...matches.map(card));
          cells.append(cell);
        }
        parent.append(cells);
      }
      lanes.append(group);
    }
  }
  function setPanel(panel) {
    const sortOpen = panel === "sort",
      viewOpen = panel === "view";
    sort.dataset.open = String(sortOpen);
    sortOptions.hidden = !sortOpen;
    options.hidden = !viewOpen;
    sortTrigger.setAttribute("aria-expanded", String(sortOpen));
    viewTrigger.setAttribute("aria-expanded", String(viewOpen));
  }
  const sortButtons = ["default", "attention", "date"].map((key) => {
    const button = element("button", "task-status-option");
    const name = key[0].toUpperCase() + key.slice(1);
    button.type = "button";
    button.dataset.sort = key;
    button.setAttribute("aria-label", name);
    button.append(
      key === "attention"
        ? element("span", "attention-dot attention-dot--today")
        : icon("cb-board-" + key + "-icon", "board-tool-icon"),
      name,
    );
    if (key !== "default")
      button.append(element("span", "board-sort-direction"));
    button.addEventListener("click", () => {
      reverse = key !== "default" && sorting === key && !reverse;
      sorting = key;
      paintSort();
      renderBoard();
    });
    sortOptions.append(button);
    return button;
  });
  function paintSort() {
    const direction =
      sorting === "date"
        ? reverse
          ? "Oldest first"
          : "Newest first"
        : sorting === "attention"
          ? reverse
            ? "Unmarked first"
            : "Attention first"
          : "Chat order";
    sortTrigger.title = direction;
    for (const button of sortButtons) {
      const selected = button.dataset.sort === sorting;
      button.setAttribute("aria-pressed", String(selected));
      button.tabIndex = selected ? 0 : -1;
      const mark = button.querySelector(".board-sort-direction");
      if (mark) mark.textContent = reverse ? "↑" : "↓";
    }
  }
  sort.addEventListener("pointerenter", () => {
    if (options.hidden) setPanel("sort");
  });
  sort.addEventListener("pointerleave", () => {
    if (inputMethod !== "keyboard" || !sort.contains(document.activeElement))
      setPanel();
  });
  sortTrigger.addEventListener("focus", () => {
    if (sortTrigger.matches(":focus-visible")) setPanel("sort");
  });
  sortTrigger.addEventListener("click", () => setPanel("sort"));
  sort.addEventListener("keydown", (event) => {
    const keys = ["ArrowRight", "ArrowLeft", "Home", "End"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    setPanel("sort");
    const i = sortButtons.indexOf(document.activeElement),
      last = sortButtons.length - 1;
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? last
          : event.key === "ArrowRight"
            ? (i + 1) % sortButtons.length
            : i <= 0
              ? last
              : i - 1;
    sortButtons[next].focus();
  });
  viewTrigger.addEventListener("click", () => {
    setPanel(options.hidden ? "view" : null);
  });
  options.addEventListener("change", renderBoard);
  clear.addEventListener("click", () => {
    scope = null;
    setPanel();
    refreshTree();
    renderBoard();
    viewTrigger.focus({ preventScroll: true });
  });
  const toolbar = frame.querySelector(".board-toolbar");
  railStrip.addEventListener("click", (event) => {
    const action = event.target.closest("button")?.dataset.projectAction;
    if (action !== "archive" && action !== "delete") return;
    if (
      action === "delete" &&
      !window.confirm("Delete Navigation ideas from this example?")
    )
      return;
    removedChat = "navigation";
    if (scope === removedChat) scope = null;
    if (activeChat === removedChat) activeChat = "website";
    showShortcuts(false);
    setMode(mode);
    renderBoard();
    const notice = document.querySelector("#cb-shortcuts-status");
    const undo = element("button", "text-button", "Undo");
    undo.type = "button";
    undo.addEventListener("click", () => {
      removedChat = null;
      notice.replaceChildren();
      setMode(mode);
      renderBoard();
      railRow.querySelector(".project-item").focus({ preventScroll: true });
    });
    notice.replaceChildren(
      action === "archive"
        ? "Archived Navigation ideas. "
        : "Deleted Navigation ideas. ",
      undo,
    );
    rows[0].querySelector(".project-item").focus({ preventScroll: true });
  });
  const toggleTree = frame.querySelector("#cb-toggle-tree");
  toggleTree.addEventListener("click", () => {
    const open = frame
      .querySelector(".project-rail")
      .toggleAttribute("data-tree-open");
    toggleTree.setAttribute("aria-expanded", String(open));
  });
  toolbar.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    const trigger = options.hidden ? sortTrigger : viewTrigger;
    trigger.focus({ preventScroll: true });
    setPanel();
    event.preventDefault();
  });
  toolbar.addEventListener("focusout", (event) => {
    if (!toolbar.contains(event.relatedTarget)) setPanel();
  });
  document.addEventListener("pointerdown", (event) => {
    if (!toolbar.contains(event.target)) setPanel();
  });
  rows.forEach((row) => {
    row.querySelector(".project-item").addEventListener("click", () => {
      const id = row.dataset.projectRow;
      if (id === "website")
        expanded[mode] =
          (mode === "dashboard" ? scope : activeChat) === id
            ? !expanded[mode]
            : true;
      if (mode === "dashboard") scope = id;
      else activeChat = id;
      frame.querySelector(".project-rail").removeAttribute("data-tree-open");
      toggleTree.setAttribute("aria-expanded", "false");
      refreshTree();
      renderBoard();
      if (mode === "projects") renderChat();
    });
  });
  destinations.forEach((btn, index) => {
    btn.addEventListener("click", () => {
      setPanel();
      setMode(["dashboard", "projects", "settings"][index]);
      if (mode === "dashboard" && sourceMessage) {
        board
          .querySelector('[data-source="' + sourceMessage + '"]')
          ?.focus({ preventScroll: true });
        sourceMessage = null;
      }
    });
    btn.addEventListener("keydown", (event) => {
      const target = {
        ArrowRight: (index + 1) % 3,
        ArrowLeft: (index + 2) % 3,
        Home: 0,
        End: 2,
      }[event.key];
      if (target === undefined) return;
      event.preventDefault();
      destinations[target].focus();
    });
  });
  settings.addEventListener("change", (event) => {
    if (event.target.name === "workspace-theme")
      document
        .querySelector(
          'input[name="theme"][value="' + event.target.value + '"]',
        )
        .click();
  });
  document
    .querySelector(".cb-header .cb-theme-control")
    .addEventListener("change", (event) => {
      settings.querySelector(
        'input[value="' + event.target.value + '"]',
      ).checked = true;
    });
  paintSort();
  renderBoard();
  setMode(mode);
}
setupDashboardSpecimen();
document
  .querySelector("#cb-picture-open")
  .addEventListener("click", () => pictureViewer.showModal());
document
  .querySelector("#cb-picture-close")
  .addEventListener("click", () => pictureViewer.close());
