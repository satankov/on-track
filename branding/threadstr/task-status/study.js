/* global document, window, navigator */
// Design study. All interactions use only the fictional messages below.
const threads = {
  riverside: { project: "Riverside Move", accent: "ocean" },
  move: { project: "Riverside Move", child: "Move day", accent: "ocean" },
  studio: { project: "Studio website", accent: "iris" },
  launch: { project: "Studio website", child: "Launch", accent: "iris" },
  guide: { project: "Field guide", accent: "moss" },
  print: { project: "Field guide", child: "Print proofs", accent: "moss" },
};
const messages = [
  {
    id: "entrance",
    thread: "move",
    time: "08:45",
    sender: "Maya",
    text: "The movers can use the west entrance. Reception has the keys.",
    labels: ["Decision"],
  },
  {
    id: "map",
    thread: "move",
    time: "09:10",
    text: "Send the west-entrance map to the crew.",
    state: "done",
  },
  {
    id: "lift",
    thread: "move",
    time: "09:24",
    text: "Confirm the freight lift booking with the building manager before Friday.",
    state: "progress",
    labels: ["Vendor", "Access"],
  },
  {
    id: "van",
    thread: "move",
    time: "09:36",
    sender: "Maya",
    text: "The van will be at the loading bay from nine until noon.",
  },
  {
    id: "keys",
    thread: "move",
    time: "10:05",
    text: "Print two copies of the key handover sheet.",
    state: "todo",
    labels: ["Attention"],
  },
  {
    id: "deposit",
    thread: "riverside",
    time: "09:12",
    text: "Check when the deposit will reach the new landlord.",
    state: "todo",
    labels: ["Attention"],
  },
  {
    id: "photo",
    thread: "studio",
    time: "08:20",
    text: "Use the new studio photo on the contact page.",
    state: "done",
    labels: ["Decision"],
  },
  {
    id: "credits",
    thread: "launch",
    time: "09:30",
    text: "Check the photo credits before the site goes live.",
    state: "progress",
  },
  {
    id: "redirect",
    thread: "launch",
    time: "10:18",
    text: "Test the redirect from the old portfolio.",
    state: "todo",
  },
  {
    id: "cover",
    thread: "print",
    time: "09:55",
    text: "Review the cover proof in daylight.",
    state: "progress",
  },
  {
    id: "index",
    thread: "guide",
    time: "10:24",
    file: "Index corrections.pdf",
    state: "todo",
  },
];
const states = { todo: "To do", progress: "In progress", done: "Done" };
const ordinaryLabels = [
  "Pin",
  "Attention",
  "Decision",
  "Question",
  "Risk",
  "Milestone",
  "Vendor",
  "Access",
  "Budget",
  "Crew",
];
const symbols = {
  All: "all",
  Files: "file",
  Links: "links",
  Pin: "pin",
  Decision: "decision",
  Question: "question",
};
const byId = (id) => document.getElementById(id);
const picker = byId("picker");
const embedded = window.parent !== window;
const collapseStatus = new WeakMap();
const selectedStatuses = new Set();
let taskFilter;
let thread = "move";
let keyboardInput = false;
let anchor = null;
const filters = new Set();
const projects = Object.keys(threads).filter((id) => !threads[id].child);

function el(tag, css, value) {
  const node = document.createElement(tag);
  if (css) node.className = css;
  if (value !== undefined) node.textContent = value;
  return node;
}
function icon(name, css = "") {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "icon " + css);
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(ns, "use");
  use.setAttribute("href", "#i-" + name);
  svg.append(use);
  return svg;
}
function button(css, title, click) {
  const node = el("button", css);
  node.type = "button";
  node.setAttribute("aria-label", title);
  node.title = title;
  node.addEventListener("click", click);
  return node;
}
function attentionDot() {
  const dot = el("span", "attention-dot attention-dot--today");
  dot.setAttribute("aria-hidden", "true");
  return dot;
}
function path(id) {
  const { project, child } = threads[id];
  return child ? project + " / " + child : project;
}
function bodyText(note) {
  return note.text ?? note.file;
}
function hasLabel(note, label) {
  return note.labels?.includes(label) ?? false;
}
function current(node, selected) {
  if (selected) node.setAttribute("aria-current", "page");
  else node.removeAttribute("aria-current");
}
function openThread(id) {
  closePicker();
  thread = id;
  resetFilters();
  renderRail();
  renderConversation();
  byId("conversation-title").focus();
  byId("history").scrollTop = 0;
}
function renderRail() {
  const rows = byId("projects");
  rows.replaceChildren();
  for (const [id, item] of Object.entries(threads)) {
    const active = thread === id;
    if (item.child && item.project !== threads[thread].project) continue;
    const row = el("li", "project-row");
    row.classList.toggle("project-row--active", active);
    row.classList.toggle("project-row--subthread", Boolean(item.child));
    row.dataset.accent = item.accent;
    const link = button("project-item", path(id), () => openThread(id));
    current(link, active);
    const copy = el("span", "project-item-copy");
    copy.append(el("strong", "", item.child ?? item.project));
    link.append(copy);
    row.append(link);
    rows.append(row);
  }
}
function labelGlyph(name) {
  if (name === "Attention") return attentionDot();
  if (name === "Risk" || name === "Milestone") {
    const mark = el(
      "span",
      "label-choice-glyph",
      name === "Risk" ? "⚠️" : "🎖️",
    );
    mark.setAttribute("aria-hidden", "true");
    return mark;
  }
  return icon(symbols[name] ?? "label", "choice-icon");
}
function populateTags(container, note) {
  for (const old of container.querySelectorAll(":scope > .message-label"))
    old.remove();
  for (const name of ordinaryLabels.filter((label) => hasLabel(note, label))) {
    const chip = el("span", "message-label");
    chip.append(labelGlyph(name));
    if (name === "Pin" || name === "Attention") {
      chip.classList.add("message-label--icon-only");
      chip.title = name;
      chip.append(el("span", "visually-hidden", name));
    } else chip.append(name);
    container.append(chip);
  }
}
function setGlyph(svg, name) {
  svg.firstElementChild.setAttribute("href", "#i-" + name);
}

function positionSwitch(zone) {
  if (zone.hidden || zone.dataset.placement === "filter") return;
  const face = zone.querySelector(".task-status-options");
  const summary = zone.querySelector(".task-status-summary");
  const picked = face.querySelector('[aria-pressed="true"]');
  face.toggleAttribute("data-picked", Boolean(picked));
  if (picked) {
    face.style.setProperty("--thumb-x", picked.offsetLeft + "px");
    face.style.setProperty("--thumb-width", picked.offsetWidth + "px");
  }
  if (zone.dataset.placement !== "message") return;

  // Reclaim just the space available on the current label line. A crowded line
  // opens back into the conversation gutter when there is room on that side.
  zone.style.removeProperty("--inline-width");
  zone.style.removeProperty("--face-x");
  zone.removeAttribute("data-opens-left");
  const rect = summary.getBoundingClientRect();
  const labels = zone.parentElement;
  const firstLine = [...labels.querySelectorAll(":scope > .message-label")]
    .map((chip) => chip.getBoundingClientRect())
    .filter((chip) => chip.top < rect.bottom && chip.bottom > rect.top);
  const end = firstLine.at(-1)?.right ?? rect.right;
  const width = face.getBoundingClientRect().width;
  if (end + width - rect.width <= labels.getBoundingClientRect().right + 0.5) {
    zone.style.setProperty("--inline-width", face.offsetWidth + "px");
    return;
  }
  const history = byId("history").getBoundingClientRect();
  const left = rect.right - width;
  const x =
    left >= history.left + 4
      ? left
      : Math.min(rect.left, history.right - width - 4);
  const offset = Math.max(history.left + 4, x) - rect.left;
  const scale = rect.width / summary.offsetWidth;
  zone.style.setProperty("--face-x", offset / scale + "px");
  zone.toggleAttribute("data-opens-left", offset < 0);
}

function paintSwitch(zone, selected) {
  const face = zone.querySelector(".task-status-options");
  const options = [...face.querySelectorAll(".task-status-option")];
  for (const option of options)
    option.setAttribute(
      "aria-pressed",
      String(selected.includes(option.dataset.value)),
    );
  const clear = face.querySelector(".task-status-clear");
  if (clear) clear.disabled = selected.length === 0;
  const entry =
    face.contains(document.activeElement) && !document.activeElement.disabled
      ? document.activeElement
      : (face.querySelector('[aria-pressed="true"]') ?? options[0]);
  for (const button of face.querySelectorAll("button"))
    button.tabIndex = button === entry ? 0 : -1;
  if (zone.dataset.open === "true" && zone.isConnected) positionSwitch(zone);
}

function makeSwitch(placement, id, describe, change) {
  const zone = el("div", "task-status-zone");
  zone.dataset.placement = placement;
  const inPanel = placement === "panel";
  const inRail = placement === "filter";
  zone.dataset.open = String(inPanel);
  const summary = el(
    "button",
    (inRail ? "history-filter-button" : "message-label") +
      " task-status-summary",
  );
  summary.type = "button";
  summary.hidden = inPanel;
  summary.append(icon("add", "task-status-glyph"));
  summary.setAttribute("aria-controls", id);
  summary.setAttribute("aria-expanded", "false");
  const face = el("div", "message-label task-status-options");
  face.id = id;
  face.inert = !inPanel;
  face.setAttribute("role", "toolbar");
  face.setAttribute("aria-label", describe);
  face.setAttribute("aria-orientation", "horizontal");
  if (!inRail) {
    const thumb = el("span", "task-status-thumb");
    thumb.setAttribute("aria-hidden", "true");
    face.append(thumb);
  }
  for (const [value, name] of Object.entries(states)) {
    const option = button("task-status-option", name, (event) =>
      change(value, event),
    );
    option.removeAttribute("title");
    option.dataset.value = value;
    option.append(icon(value, "task-status-glyph"), el("span", "", name));
    face.append(option);
  }
  if (!inRail) {
    const clear = button("task-status-clear", "Clear task status", (event) =>
      change(null, event),
    );
    clear.tabIndex = -1;
    clear.append(icon("clear", "task-status-glyph"));
    face.append(clear);
  }
  zone.append(summary, face);

  let keyboardOwnsStrip = false;
  let switchingFace = false;
  let hoverOrigin = null;
  function expand(focusChoice) {
    switchingFace = true;
    zone.dataset.open = "true";
    face.inert = false;
    summary.setAttribute("aria-expanded", "true");
    summary.tabIndex = inRail ? 0 : -1;
    positionSwitch(zone);
    if (focusChoice) {
      keyboardOwnsStrip = true;
      const entry =
        face.querySelector('[aria-pressed="true"]') ??
        face.querySelector(".task-status-option");
      entry.focus({ preventScroll: true });
    }
    switchingFace = false;
  }
  function collapse(restore = false) {
    if (inPanel || zone.dataset.open !== "true") return;
    switchingFace = true;
    const shouldFocus = restore || face.contains(document.activeElement);
    zone.dataset.open = "false";
    summary.setAttribute("aria-expanded", "false");
    summary.tabIndex = 0;
    if (shouldFocus) summary.focus({ preventScroll: true });
    face.inert = true;
    keyboardOwnsStrip = false;
    hoverOrigin = null;
    switchingFace = false;
  }
  collapseStatus.set(zone, collapse);
  zone.addEventListener("pointerenter", (event) => {
    if (placement === "message" && zone.dataset.open === "false")
      hoverOrigin = { x: event.clientX, y: event.clientY };
    expand(false);
  });
  zone.addEventListener("pointermove", (event) => {
    if (
      hoverOrigin &&
      Math.hypot(event.clientX - hoverOrigin.x, event.clientY - hoverOrigin.y) >
        4
    )
      hoverOrigin = null;
  });
  // Clicking the compact mark should only open it, even if a choice or Clear
  // appeared underneath the pointer as the mark expanded.
  face.addEventListener(
    "click",
    (event) => {
      if (!hoverOrigin || event.detail === 0) return;
      hoverOrigin = null;
      event.stopPropagation();
      (
        face.querySelector('[aria-pressed="true"]') ??
        face.querySelector(".task-status-option")
      ).focus({ preventScroll: true });
    },
    true,
  );
  zone.addEventListener("pointerdown", () => {
    keyboardOwnsStrip = false;
  });
  zone.addEventListener("pointerleave", () => {
    if (!keyboardOwnsStrip || !zone.contains(document.activeElement))
      collapse();
  });
  summary.addEventListener("focus", () => {
    if (keyboardInput && !switchingFace) expand(!inRail);
  });
  summary.addEventListener("click", (event) => {
    if (inRail) change("tasks", event);
    expand(keyboardInput && !inRail);
  });
  face.addEventListener("focusin", (event) => {
    if (keyboardInput) keyboardOwnsStrip = true;
    for (const item of face.querySelectorAll("button"))
      item.tabIndex = item === event.target ? 0 : -1;
  });
  zone.addEventListener("focusout", (event) => {
    if (switchingFace || zone.contains(event.relatedTarget)) return;
    keyboardOwnsStrip = false;
    if (keyboardInput || !zone.matches(":hover")) collapse();
  });
  zone.addEventListener("keydown", (event) => {
    if (
      isAdditiveActivation(event) &&
      (event.target.matches(".task-status-option") ||
        (inRail && event.target === summary))
    ) {
      event.preventDefault();
      if (!event.repeat) change(event.target.dataset.value ?? "tasks", event);
      return;
    }
    if (!inPanel && event.key === "Escape" && zone.dataset.open === "true") {
      event.preventDefault();
      event.stopPropagation();
      collapse(true);
      return;
    }
    const items = [...face.querySelectorAll("button:enabled")];
    const index = items.indexOf(event.target);
    const next = {
      ArrowRight: (index + 1) % items.length,
      ArrowLeft:
        index < 0
          ? items.length - 1
          : (index + items.length - 1) % items.length,
      Home: 0,
      End: items.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    if (zone.dataset.open !== "true") expand(true);
    keyboardOwnsStrip = true;
    items[next].focus({ preventScroll: true });
  });
  return zone;
}

function updateStrip(zone, note) {
  const name = states[note.state];
  zone.hidden = zone.dataset.placement === "message" && !name;
  const summary = zone.querySelector(".task-status-summary");
  summary.setAttribute(
    "aria-label",
    name ? "Change task status, " + name : "Set task status",
  );
  setGlyph(summary.querySelector("svg"), note.state ?? "add");
  zone.toggleAttribute("data-assigned", Boolean(name));
  paintSwitch(zone, note.state ? [note.state] : []);
}

function statusStrip(note, placement) {
  const zone = makeSwitch(
    placement,
    placement + "-choices-" + note.id,
    "Task status",
    (value) => {
      if (!value && placement === "message") collapseStatus.get(zone)();
      note.state = value;
      refreshNote(note);
      if (!value && zone.isConnected) {
        if (placement === "message")
          byId("labels-" + note.id)?.focus({ preventScroll: true });
        else if (keyboardInput)
          zone
            .querySelector(".task-status-option")
            .focus({ preventScroll: true });
      }
      byId("announcement").textContent =
        (states[value] ?? "Task status cleared") + ". " + bodyText(note);
    },
  );
  zone.dataset.statusFor = note.id;
  updateStrip(zone, note);
  return zone;
}
function noteRow(note) {
  const row = el(
    "li",
    "message-row message-row--" + (note.sender ? "participant" : "own"),
  );
  row.id = "note-" + note.id;
  row.tabIndex = -1;
  const stack = el("div", "message-stack");
  const bubble = el("div", "message-bubble");
  if (note.sender) {
    const name = el("div", "message-sender", note.sender);
    name.dataset.senderColor = "ocean";
    bubble.append(name);
  }
  bubble.append(el("div", "note-body", bodyText(note)));
  const footer = el("div", "study-meta");
  const labels = el("div", "message-labels");
  labels.id = "tags-" + note.id;
  labels.append(statusStrip(note, "message"));
  populateTags(labels, note);
  footer.append(labels, el("span", "message-time", note.time));
  bubble.append(footer);
  const actions = el("div", "message-actions");
  const trigger = button(
    "message-action",
    "Change labels — " + bodyText(note),
    () => openNotePicker(note, trigger),
  );
  trigger.id = "labels-" + note.id;
  trigger.setAttribute("aria-expanded", "false");
  trigger.setAttribute("aria-controls", "picker");
  trigger.append(icon("label"));
  actions.append(trigger);
  stack.append(bubble, actions);
  row.append(stack);
  return row;
}
function matches(note, filter) {
  if (filter === "All") return true;
  if (filter === "Files") return Boolean(note.file);
  if (filter === "Links") return false;
  return hasLabel(note, filter === "Alert" ? "Attention" : filter);
}
function matchesSelection(note) {
  return (
    (!selectedStatuses.size || selectedStatuses.has(note.state)) &&
    [...filters].every((key) => matches(note, key))
  );
}
function resetFilters() {
  selectedStatuses.clear();
  filters.clear();
}
function applyFilter(key, additive) {
  if (!additive || key === "All") resetFilters();
  if (key === "All") return;
  if (additive && filters.has(key)) filters.delete(key);
  else filters.add(key);
}
function renderConversation() {
  const context = threads[thread];
  byId("conversation").dataset.accent = context.accent;
  const heading = byId("conversation-title");
  heading.replaceChildren();
  if (context.child && !embedded) {
    const parent = button(
      "subthread-parent-title",
      "Open " + context.project,
      () =>
        openThread(
          projects.find((id) => threads[id].project === context.project),
        ),
    );
    parent.textContent = context.project;
    heading.append(parent, el("span", "subthread-title-separator", "/"));
  }
  heading.append(
    el(
      "span",
      "conversation-title",
      embedded ? path(thread) : (context.child ?? context.project),
    ),
  );
  const notes = messages.filter((note) => note.thread === thread);
  const visible = notes.filter(matchesSelection);
  byId("message-list").replaceChildren(
    ...(visible.length
      ? visible.map(noteRow)
      : [el("li", "empty-row", "No messages match these filters.")]),
  );
  renderFilters(notes);
}
function isAdditive(event) {
  return /Mac/i.test(navigator.platform)
    ? event.metaKey && !event.ctrlKey
    : event.ctrlKey && !event.metaKey;
}
function isAdditiveActivation(event) {
  return (event.key === "Enter" || event.key === " ") && isAdditive(event);
}
function ordinaryFilter(key, notes) {
  const selected =
    key === "All" ? !filters.size && !selectedStatuses.size : filters.has(key);
  const count = notes.filter((note) => matches(note, key)).length;
  function select(event) {
    applyFilter(key, isAdditive(event));
    renderConversation();
    byId("filter-" + key).focus();
  }
  const trigger = button("history-filter-button", key + ", " + count, select);
  trigger.addEventListener("keydown", (event) => {
    if (!isAdditiveActivation(event)) return;
    event.preventDefault();
    if (!event.repeat) select(event);
  });
  trigger.id = "filter-" + key;
  trigger.classList.toggle("history-filter-button--active", selected);
  trigger.setAttribute("aria-pressed", String(selected));
  const glyph = el("span", "history-filter-icon");
  glyph.append(key === "Alert" ? attentionDot() : labelGlyph(key));
  trigger.append(
    glyph,
    el("span", "history-filter-label", key),
    el("span", "history-filter-count", count),
  );
  return trigger;
}

function renderFilters(notes) {
  const pinned = byId("pinned-filters");
  if (!taskFilter) {
    taskFilter = makeSwitch(
      "filter",
      "task-filter-choices",
      "Filter tasks",
      (value, event) => {
        const additive = isAdditive(event);
        if (!additive) resetFilters();
        if (value === "tasks") {
          const all = Object.keys(states);
          const remove =
            additive && all.every((key) => selectedStatuses.has(key));
          selectedStatuses.clear();
          if (!remove) for (const key of all) selectedStatuses.add(key);
        } else if (additive && selectedStatuses.has(value))
          selectedStatuses.delete(value);
        else selectedStatuses.add(value);
        renderConversation();
        const selected = Object.keys(states).filter((key) =>
          selectedStatuses.has(key),
        );
        const resultCount =
          byId("message-list").querySelectorAll(".message-row").length;
        byId("announcement").textContent =
          (selected.length
            ? selected.map((key) => states[key]).join(" or ")
            : "Task filter cleared") +
          ". " +
          resultCount +
          (resultCount === 1 ? " matching message." : " matching messages.");
      },
    );
    const summary = taskFilter.querySelector(".task-status-summary");
    summary.id = "filter-Tasks";
    summary.setAttribute("aria-describedby", "multi-help");
    const glyph = el("span", "history-filter-icon");
    glyph.append(icon("tasks", "task-status-glyph"));
    summary.replaceChildren(
      glyph,
      el("span", "history-filter-label", "Tasks"),
      el("span", "history-filter-count"),
    );
    pinned.append(taskFilter);
  }
  byId("filter-All")?.remove();
  pinned.prepend(ordinaryFilter("All", notes));
  const selected = Object.keys(states).filter((key) =>
    selectedStatuses.has(key),
  );
  const count = notes.filter(
    (note) =>
      note.state && (!selected.length || selectedStatuses.has(note.state)),
  ).length;
  const summary = byId("filter-Tasks");
  const allSelected = selected.length === Object.keys(states).length;
  const names = allSelected
    ? ""
    : selected.map((key) => states[key]).join(" or ");
  summary.setAttribute(
    "aria-pressed",
    allSelected ? "true" : selected.length ? "mixed" : "false",
  );
  summary.setAttribute(
    "aria-label",
    names ? "Tasks, " + names + ", " + count : "Tasks, " + count,
  );
  summary.classList.toggle(
    "history-filter-button--active",
    selected.length > 0,
  );
  summary.querySelector(".history-filter-count").textContent = count;
  paintSwitch(taskFilter, selected);
  byId("filters").replaceChildren(
    ...["Files", "Links", "Pin", "Alert", ...ordinaryLabels.slice(2)].map(
      (key) => ordinaryFilter(key, notes),
    ),
  );
}
function positionPicker() {
  if (picker.hidden || !anchor) return;
  const rect = anchor.getBoundingClientRect();
  const bottom =
    document.querySelector(".study-tools").getBoundingClientRect().top - 8;
  const above = rect.top - 16;
  const below = bottom - rect.bottom - 8;
  const up = picker.scrollHeight > below && above > below;
  picker.style.maxHeight = Math.max(44, up ? above : below) + "px";
  picker.style.left =
    Math.round(
      Math.max(
        8,
        Math.min(rect.left, window.innerWidth - picker.offsetWidth - 8),
      ),
    ) + "px";
  picker.style.top =
    Math.round(up ? rect.top - picker.offsetHeight - 7 : rect.bottom + 7) +
    "px";
}
function closePicker(restore = false) {
  const trigger = anchor;
  picker.hidden = true;
  anchor = null;
  trigger?.setAttribute("aria-expanded", "false");
  if (restore && trigger?.isConnected) trigger.focus();
}
function mountPicker(trigger, groups, accent) {
  if (anchor === trigger && !picker.hidden) return closePicker(true);
  closePicker();
  anchor = trigger;
  picker.replaceChildren(...groups);
  picker.dataset.accent = accent;
  trigger.setAttribute("aria-expanded", "true");
  picker.hidden = false;
  positionPicker();
  const statusRow = picker.querySelector('[data-placement="panel"]');
  if (statusRow) positionSwitch(statusRow);
  if (keyboardInput) {
    const first =
      picker.querySelector('.task-status-options button[tabindex="0"]') ??
      picker.querySelector("button,input");
    first?.focus({ preventScroll: true });
  } else picker.focus({ preventScroll: true });
}
function labelChoice(parent, key, checked, mark, change) {
  const label = el("label", "message-label-choice");
  const input = el("input");
  input.type = "checkbox";
  input.name = key;
  input.value = key;
  input.checked = checked;
  input.addEventListener("change", () => change(input.checked));
  const copy = el("span");
  copy.append(mark, key);
  label.append(input, copy);
  parent.append(label);
}
function refreshNote(note) {
  if (!matchesSelection(note)) {
    closePicker();
    renderConversation();
    const filter = selectedStatuses.size ? "Tasks" : [...filters][0];
    byId("filter-" + filter).focus();
    return;
  }
  populateTags(byId("tags-" + note.id), note);
  for (const zone of document.querySelectorAll(
    '[data-status-for="' + note.id + '"]',
  )) {
    updateStrip(zone, note);
  }
  renderFilters(messages.filter((item) => item.thread === thread));
}
function openNotePicker(note, trigger) {
  const labels = el("fieldset", "label-grid");
  labels.setAttribute("aria-label", "Labels");
  const lead = el("div", "task-label-section");
  lead.append(statusStrip(note, "panel"));
  labels.append(lead);
  for (const key of ordinaryLabels) {
    labelChoice(
      labels,
      key,
      hasLabel(note, key),
      labelGlyph(key),
      (selected) => {
        note.labels = (note.labels ?? []).filter((label) => label !== key);
        if (selected) note.labels.push(key);
        refreshNote(note);
        byId("announcement").textContent =
          key + (selected ? " added." : " removed.");
      },
    );
  }
  mountPicker(trigger, [labels], threads[note.thread].accent);
}

byId("reset-example").addEventListener("click", () => window.location.reload());
if (embedded) {
  document.documentElement.dataset.embedded = "";
  window.addEventListener("message", (event) => {
    if (
      event.source !== window.parent ||
      !["light", "neutral", "dark"].includes(event.data)
    )
      return;
    document.documentElement.dataset.theme = event.data;
  });
}
byId("theme").addEventListener("change", (event) => {
  document.documentElement.dataset.theme = event.target.value;
});
document.addEventListener(
  "pointerdown",
  () => {
    keyboardInput = false;
  },
  true,
);
document.addEventListener(
  "keydown",
  () => {
    keyboardInput = true;
  },
  true,
);
document.addEventListener("pointerdown", (event) => {
  if (
    !picker.hidden &&
    !picker.contains(event.target) &&
    !anchor?.contains(event.target)
  )
    closePicker();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    const scope = picker.hidden ? document : picker;
    const hovered = scope.querySelector(
      '.task-status-zone:not([data-placement="panel"])[data-open="true"]:hover',
    );
    if (hovered) {
      event.preventDefault();
      collapseStatus.get(hovered)();
      return;
    }
    if (picker.hidden) return;
    event.preventDefault();
    closePicker(true);
  }
  if (!picker.hidden && event.key === "Tab") {
    const entries = [...picker.querySelectorAll("input,button")].filter(
      (node) =>
        node.tabIndex >= 0 &&
        !node.disabled &&
        !node.closest("[inert]") &&
        window.getComputedStyle(node).visibility !== "hidden",
    );
    if (event.target === (event.shiftKey ? entries[0] : entries.at(-1)))
      closePicker(true);
  }
});
// Adjust for viewport movement; same-note edits keep the open panel under the pointer.
window.addEventListener("resize", () => {
  positionPicker();
  for (const zone of document.querySelectorAll(
    '.task-status-zone[data-open="true"]',
  ))
    positionSwitch(zone);
});
document.addEventListener("scroll", positionPicker, true);
renderRail();
renderConversation();
