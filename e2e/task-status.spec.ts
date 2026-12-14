import type { APIRequestContext, Locator, Page, Route } from "@playwright/test";
import { THEMES } from "../src/client/theme.js";
import type { TaskStatus } from "../src/domain/task-status.js";
import type { ChatDetail } from "../src/domain/types.js";
import { expect, test } from "./fixtures.js";

type ExampleNote = {
  body: string;
  status?: TaskStatus;
  milestone?: boolean;
  sender?: string;
};

const aboutTheBooking =
  "Confirm the freight lift booking with the building manager before Friday.";
const movingNotes: ExampleNote[] = [
  { body: "Print the key handover sheet.", status: "todo" },
  { body: aboutTheBooking, status: "in_progress", milestone: true },
  { body: "Send the entrance map to the crew.", status: "done" },
  { body: "The van will arrive at nine." },
];

async function openConversation(
  page: Page,
  request: APIRequestContext,
  url: string,
  title: string,
  notes: readonly ExampleNote[],
) {
  const created = await request.post(`${url}/api/chats`, {
    data: { title, accent: "ocean" },
  });
  expect(created.ok()).toBe(true);
  const chat = await created.json();
  const chatUrl = `${url}/api/chats/${chat.id}`;
  for (const note of notes) {
    const added = await request.post(`${chatUrl}/notes`, {
      multipart: {
        body: note.body,
        ...(note.sender && { sender: note.sender }),
      },
    });
    expect(added.ok()).toBe(true);
    const { id } = await added.json();
    const noteUrl = `${chatUrl}/notes/${id}`;
    if (note.milestone) {
      const label = await request.put(`${noteUrl}/labels/milestone`);
      expect(label.ok()).toBe(true);
    }
    if (note.status) {
      const task = await request.put(`${noteUrl}/task-status`, {
        data: { expected: null, status: note.status },
      });
      expect(task.ok()).toBe(true);
    }
  }
  await page.goto(url);
  const open = page.getByRole("button", { name: `Open ${title}`, exact: true });
  await open.click();
  return { open, chatUrl };
}

async function bounds(control: Locator) {
  await expect(control).toBeVisible();
  return (await control.boundingBox())!;
}

// A summary can hide as soon as the pointer enters its slot.
async function pointAt(control: Locator) {
  const { x, y, height } = await bounds(control);
  await control.page().mouse.move(x + 6, y + height / 2);
}

async function captureControls(
  page: Page,
  path: string,
  ...controls: Locator[]
) {
  const boxes = await Promise.all(controls.map(bounds));
  const viewport = page.viewportSize()!;
  const x = Math.max(0, Math.floor(Math.min(...boxes.map((box) => box.x))) - 8);
  const y = Math.max(0, Math.floor(Math.min(...boxes.map((box) => box.y))) - 8);
  const right = Math.min(
    viewport.width,
    Math.ceil(Math.max(...boxes.map((box) => box.x + box.width))) + 8,
  );
  const bottom = Math.min(
    viewport.height,
    Math.ceil(Math.max(...boxes.map((box) => box.y + box.height))) + 8,
  );
  await page.screenshot({
    path,
    scale: "css",
    animations: "disabled",
    clip: { x, y, width: right - x, height: bottom - y },
  });
}

test("shows a task in the first label slot and persists pointer edits after reload", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  await request.patch(`${localApp.url}/api/preferences`, {
    data: { theme: "dark" },
  });
  const { open } = await openConversation(
    page,
    request,
    localApp.url,
    "Lift booking",
    [{ body: aboutTheBooking, milestone: true, sender: "Maya" }],
  );
  const row = page.locator(".message-row").filter({ hasText: aboutTheBooking });
  const labels = row.locator(".message-labels");
  const milestone = labels.locator('[data-label="milestone"]');
  const changeLabels = row.getByRole("button", { name: "Change labels" });
  await changeLabels.click();
  const picker = row.locator(".message-label-popover");
  await expect(picker.getByText("Message labels", { exact: true })).toHaveCount(
    0,
  );
  const pickerChoices = picker.getByRole("toolbar", { name: "Task status" });
  await expect(pickerChoices.getByRole("button")).toHaveText([
    "To do",
    "In progress",
    "Done",
  ]);
  await pickerChoices.getByRole("button", { name: "In progress" }).click();
  await expect(
    pickerChoices.getByRole("button", { name: "In progress" }),
  ).toHaveAttribute("aria-pressed", "true");
  await captureControls(
    page,
    testInfo.outputPath("message-picker.png"),
    row.locator(".message-bubble"),
    changeLabels,
    picker,
  );
  await page.getByRole("button", { name: "All 1", exact: true }).click();
  const mark = labels.getByRole("button", {
    name: "Change task status, In progress",
  });
  const compact = await bounds(mark);
  const ordinary = await bounds(milestone);
  expect(ordinary.height).toBe(18);
  expect(compact.height).toBe(ordinary.height);
  expect(compact.width).toBe(25);
  expect(compact.y).toBe(ordinary.y);
  expect(compact.x + compact.width).toBeLessThanOrEqual(ordinary.x);
  expect((await bounds(mark.locator("svg"))).height).toBe(14);
  expect(
    await mark.evaluate((el) => getComputedStyle(el).backgroundColor),
  ).not.toBe(
    await milestone.evaluate((el) => getComputedStyle(el).backgroundColor),
  );
  await expect(mark).toHaveText("");
  const bubble = row.locator(".message-bubble");
  await captureControls(
    page,
    testInfo.outputPath("status-at-rest.png"),
    bubble,
  );
  const initialHeight = (await bounds(bubble)).height;
  await pointAt(mark);
  const choices = labels.getByRole("toolbar", { name: "Task status" });
  const progress = choices.getByRole("button", { name: "In progress" });
  await expect(progress).toHaveAttribute("aria-pressed", "true");
  expect((await bounds(choices)).height).toBe(ordinary.height);
  expect((await bounds(milestone)).y).toBe(ordinary.y);
  expect((await bounds(bubble)).height).toBe(initialHeight);
  const fontSize = await milestone.evaluate(
    (el) => getComputedStyle(el).fontSize,
  );
  await expect(progress).toHaveCSS("font-size", fontSize);
  await captureControls(
    page,
    testInfo.outputPath("status-on-hover.png"),
    bubble,
    choices,
  );
  await choices.getByRole("button", { name: "Done", exact: true }).click();
  await page.mouse.move(0, 0);
  const done = labels.getByRole("button", { name: "Change task status, Done" });
  await expect(done).toBeVisible();
  await page.reload();
  await open.click();
  await expect(done).toBeVisible();
  await expect(milestone).toBeVisible();
  await pointAt(done);
  await choices.getByRole("button", { name: "Clear task status" }).click();
  await expect(
    labels.getByRole("button", { name: /Change task status/ }),
  ).toHaveCount(0);
  await expect(milestone).toBeVisible();
  await expect(page.getByRole("button", { name: "Tasks, 0" })).toBeVisible();
});

test("expands Tasks to the right and combines status and ordinary filters with the desktop modifier", async ({
  page,
  request,
  localApp,
  isMobile,
}, testInfo) => {
  await request.patch(`${localApp.url}/api/preferences`, {
    data: { theme: "dark" },
  });
  const modifier = await page.evaluate(() =>
    /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent)
      ? "Meta"
      : "Control",
  );
  await openConversation(
    page,
    request,
    localApp.url,
    "Move day filters",
    movingNotes,
  );
  const rows = page.locator(".message-row");
  const rail = page.getByRole("navigation", { name: "History filters" });
  const all = rail.getByRole("button", { name: "All 4" });
  const tasks = rail.getByRole("button", { name: /^Tasks,/ });
  const files = rail.getByRole("button", { name: "Files 0" });
  const milestone = rail.getByRole("button", { name: "Milestone 1" });
  const choices = rail.getByRole("toolbar", { name: "Filter tasks" });
  await expect(tasks).toHaveAccessibleName("Tasks, 3");
  await expect(choices).toBeHidden();
  const anchor = await bounds(tasks);
  const native = await bounds(files);
  expect(anchor.height).toBe(native.height);
  if (isMobile) {
    expect(anchor.y).toBe(native.y);
    expect(anchor.x).toBeGreaterThan((await bounds(all)).x);
    expect(anchor.x).toBeLessThan(native.x);
    await tasks.focus();
  } else {
    expect(anchor.x).toBe(native.x);
    expect(anchor.width).toBe(native.width);
    expect(anchor.height).toBe(42);
    expect(anchor.y).toBeGreaterThan((await bounds(all)).y);
    expect(anchor.y).toBeLessThan(native.y);
    await pointAt(tasks);
  }
  await expect(choices.getByRole("button")).toHaveText([
    "To do",
    "In progress",
    "Done",
  ]);
  const todo = choices.getByRole("button", { name: "To do", exact: true });
  const progress = choices.getByRole("button", { name: "In progress" });
  const done = choices.getByRole("button", { name: "Done", exact: true });
  expect((await bounds(todo)).x).toBeGreaterThanOrEqual(
    anchor.x + anchor.width,
  );
  await expect(rows).toHaveCount(4);
  expect((await bounds(choices)).height).toBe(native.height);
  await expect(todo).toHaveCSS(
    "font-size",
    await files.evaluate((el) => getComputedStyle(el).fontSize),
  );
  await tasks.click();
  await expect(rows).toHaveCount(3);
  await expect(choices.getByRole("button", { pressed: true })).toHaveCount(3);
  await expect(tasks).toHaveAttribute("aria-pressed", "true");
  await done.click({ modifiers: [modifier] });
  await expect(rows).toHaveCount(2);
  await expect(tasks).toHaveAttribute("aria-pressed", "mixed");
  await todo.click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Print the key handover sheet.");
  await progress.click({ modifiers: [modifier] });
  await expect(rows).toHaveCount(2);
  await expect(todo).toHaveAttribute("aria-pressed", "true");
  await expect(progress).toHaveAttribute("aria-pressed", "true");
  await captureControls(
    page,
    testInfo.outputPath("tasks-two-selected.png"),
    all,
    tasks,
    files,
    choices,
  );
  // The expanded strip covers the adjacent filters in a horizontal rail.
  if (isMobile) {
    await progress.press("Escape");
    await expect(choices).toBeHidden();
  }
  await milestone.click({ modifiers: [modifier] });
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText(aboutTheBooking);
  await expect(tasks).toHaveAccessibleName("Tasks, To do or In progress, 2");
  if (isMobile) await tasks.focus();
  else await pointAt(tasks);
  await progress.click({ modifiers: [modifier] });
  await expect(rows).toHaveCount(0);
  await todo.click({ modifiers: [modifier] });
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText(aboutTheBooking);
  await expect(milestone).toHaveAttribute("aria-pressed", "true");
  await expect(tasks).toHaveAccessibleName("Tasks, 3");
  await done.click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Send the entrance map to the crew.");
  await expect(milestone).toHaveAttribute("aria-pressed", "false");
  await all.click();
  await expect(choices).toBeHidden();
  await expect(rows).toHaveCount(4);
});

test("keeps task marks highlighted across themes and the enlarged picker operable with reduced motion", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  const { open } = await openConversation(
    page,
    request,
    localApp.url,
    "Status colors",
    movingNotes,
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  const row = page.locator(".message-row").filter({ hasText: aboutTheBooking });
  const mark = row.getByRole("button", {
    name: "Change task status, In progress",
  });
  const ordinary = row.locator('[data-label="milestone"]');
  for (const theme of THEMES) {
    const preference = await request.patch(`${localApp.url}/api/preferences`, {
      data: { theme },
    });
    expect(preference.ok()).toBe(true);
    await page.reload();
    await open.click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    expect(
      await mark.evaluate((el) => getComputedStyle(el).backgroundColor),
    ).not.toBe(
      await ordinary.evaluate((el) => getComputedStyle(el).backgroundColor),
    );
    await captureControls(
      page,
      testInfo.outputPath(`mark-${theme}.png`),
      row.locator(".message-bubble"),
    );
  }
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await row.getByRole("button", { name: "Change labels" }).click();
  const panel = row.locator(".message-label-popover");
  const track = panel.getByRole("toolbar", { name: "Task status" });
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  expect((await bounds(track)).height).toBe(
    (await bounds(panel.locator(".message-label-choice").first())).height,
  );
  const options = track.getByRole("button");
  await expect(options).toHaveCount(4);
  for (const button of await options.all()) {
    // WebKit can round a fully visible fractional width down by 1/64 CSS px.
    // At this size a single clipped pixel still fails the assertion.
    await expect(button).toBeInViewport({ ratio: 0.999 });
    expect(
      await button.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
  }
  await track.getByRole("button", { name: "Done", exact: true }).click();
  await expect(
    track.getByRole("button", { name: "Done", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(track.locator(".task-status-thumb")).toHaveCSS(
    "transition-duration",
    "0s",
  );
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  const selected = track.getByRole("button", { name: "Done", exact: true });
  expect(await selected.evaluate((el) => getComputedStyle(el).color)).not.toBe(
    await track
      .locator(".task-status-thumb")
      .evaluate((el) => getComputedStyle(el).backgroundColor),
  );
});

test("browses status options by keyboard and restores focus when a filtered task disappears", async ({
  page,
  request,
  localApp,
}) => {
  // macOS reserves physical Ctrl-click for a context menu. Drive this
  // non-Apple shortcut with a real keyboard while the pointer test uses the host.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "platform", { get: () => "Win32" });
  });
  await openConversation(
    page,
    request,
    localApp.url,
    "Keyboard move",
    movingNotes,
  );
  const rows = page.locator(".message-row");
  const rail = page.getByRole("navigation", { name: "History filters" });
  const all = rail.getByRole("button", { name: "All 4" });
  const tasks = rail.getByRole("button", { name: /^Tasks,/ });
  const choices = rail.getByRole("toolbar", { name: "Filter tasks" });
  const todo = choices.getByRole("button", { name: "To do", exact: true });
  const progress = choices.getByRole("button", { name: "In progress" });
  await all.focus();
  await page.keyboard.press("Tab");
  await expect(tasks).toBeFocused();
  await page.keyboard.press("Space");
  await expect(rows).toHaveCount(3);
  await page.keyboard.press("ArrowRight");
  await expect(todo).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  await expect(progress).toBeFocused();
  await page.keyboard.press("Control+Space");
  await expect(rows).toHaveCount(2);
  await expect(choices.getByRole("button", { pressed: true })).toHaveCount(2);
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(tasks).toBeFocused();
  await expect(choices).toBeHidden();
  const mark = rows.getByRole("button", {
    name: "Change task status, In progress",
  });
  await mark.focus();
  const states = rows.getByRole("toolbar", { name: "Task status" });
  await expect(
    states.getByRole("button", { name: "In progress" }),
  ).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(
    states.getByRole("button", { name: "Done", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(0);
  await expect(tasks).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(tasks).toBeFocused();
  await all.click();
  await expect(
    rows
      .filter({ hasText: aboutTheBooking })
      .getByRole("button", { name: "Change task status, Done" }),
  ).toBeVisible();
});

test("aligns all Edit checkboxes before and after adding a custom label", async ({
  page,
  request,
  localApp,
}) => {
  await openConversation(page, request, localApp.url, "Label settings", []);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const form = page.getByRole("main", { name: "Edit project" });
  const checkboxes = form.getByRole("checkbox");
  async function expectOneColumn() {
    const centers = await checkboxes.evaluateAll((inputs) =>
      inputs.map((input) => {
        const box = input.getBoundingClientRect();
        return box.x + box.width / 2;
      }),
    );
    expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(
      0.5,
    );
  }
  await expect(
    form.getByRole("checkbox", { name: "Task status" }),
  ).toBeVisible();
  await expect(
    form.getByRole("checkbox", { name: "Collapse long messages by default" }),
  ).toBeVisible();
  await expectOneColumn();
  await form.getByRole("textbox", { name: "Label name 1" }).fill("Review");
  const custom = form.getByRole("checkbox", { name: "Enable Review" });
  await expect(custom).toBeVisible();
  await expectOneColumn();
  await page.setViewportSize({ width: 1024, height: 768 });
  await expectOneColumn();
  const customBox = await bounds(custom);
  const discard = await bounds(
    form.getByRole("button", { name: "Discard Review" }),
  );
  expect(discard.x + discard.width).toBeLessThan(customBox.x);
});

test("turning off Task status hides and clears the filter while keeping existing tasks editable", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  const { open } = await openConversation(
    page,
    request,
    localApp.url,
    "Old tasks",
    [
      { body: aboutTheBooking, status: "in_progress", milestone: true },
      { body: "The van will arrive at nine." },
    ],
  );
  const edit = page.getByRole("button", { name: "Edit", exact: true });
  const rail = page.getByRole("navigation", { name: "History filters" });
  const tasks = rail.getByRole("button", { name: /^Tasks,/ });
  const all = rail.getByRole("button", { name: "All 2" });
  await tasks.click();
  await expect(page.locator(".message-row")).toHaveCount(1);
  await edit.click();
  const settings = page.getByRole("group", {
    name: "Task status",
    exact: true,
  });
  const labels = page.getByRole("group", { name: "Project labels" });
  const toggle = settings.getByRole("checkbox", { name: "Task status" });
  await expect(toggle).toBeChecked();
  const settingBounds = await bounds(settings);
  expect(settingBounds.y + settingBounds.height).toBeLessThanOrEqual(
    (await bounds(labels)).y,
  );
  await captureControls(
    page,
    testInfo.outputPath("project-task-settings.png"),
    settings,
    labels,
  );
  const risk = labels.getByRole("button", { name: "Reorder Risk" });
  await risk.dragTo(settings.getByText("In progress"));
  await expect(
    labels.getByRole("button", { name: /^Reorder / }).nth(2),
  ).toHaveAccessibleName("Reorder Risk");
  await expect(toggle).toBeChecked();
  await toggle.focus();
  await toggle.press("Space");
  await expect(toggle).not.toBeChecked();
  await page.getByRole("button", { name: "Back to project" }).click();
  await expect(tasks).toHaveAttribute("aria-pressed", "true");
  await edit.click();
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(edit).toBeVisible();
  await expect(tasks).toHaveCount(0);
  await expect(all).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".message-row")).toHaveCount(2);
  await page.reload();
  await open.click();
  await expect(tasks).toHaveCount(0);
  const rows = page.locator(".message-row");
  const ordinary = rows.filter({ hasText: "The van will arrive at nine." });
  await ordinary.getByRole("button", { name: "Change labels" }).click();
  const picker = ordinary.locator(".message-label-popover");
  await expect(picker.getByRole("checkbox", { name: "Pin" })).toBeVisible();
  await expect(
    picker.getByRole("toolbar", { name: "Task status" }),
  ).toHaveCount(0);
  await all.click();
  const task = rows.filter({ hasText: aboutTheBooking });
  await pointAt(
    task.getByRole("button", { name: "Change task status, In progress" }),
  );
  const choices = task.getByRole("toolbar", { name: "Task status" });
  await choices.getByRole("button", { name: "Done", exact: true }).click();
  await page.mouse.move(0, 0);
  const done = task.getByRole("button", { name: "Change task status, Done" });
  await pointAt(done);
  await choices.getByRole("button", { name: "Clear task status" }).click();
  await expect(page.getByRole("button", { name: /^Tasks,/ })).toHaveCount(0);
  await expect(task.locator('[data-label="milestone"]')).toBeVisible();
  await edit.click();
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(tasks).toHaveAccessibleName("Tasks, 0");
  await expect(tasks).toHaveAttribute("aria-pressed", "false");
  await ordinary.getByRole("button", { name: "Change labels" }).click();
  await picker.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByRole("button", { name: "Tasks, 1" })).toBeVisible();
});

test("shows the winning task status when two windows change the same message", async ({
  page,
  request,
  localApp,
}) => {
  const title = "Shared lift booking";
  const { chatUrl } = await openConversation(
    page,
    request,
    localApp.url,
    title,
    [{ body: aboutTheBooking, status: "todo" }],
  );
  const second = await page.context().newPage();
  await second.goto(localApp.url);
  await second
    .getByRole("button", { name: `Open ${title}`, exact: true })
    .click();
  const toDo = { name: "Change task status, To do" };
  const inProgress = { name: "Change task status, In progress" };
  const done = { name: "Change task status, Done" };
  const firstOptions = page.getByRole("toolbar", { name: "Task status" });
  let hold!: (route: Route) => void;
  const pending = new Promise<Route>((resolve) => {
    hold = resolve;
  });
  // Keep one real write in flight until the second window has saved its edit.
  await page.route("**/task-status", (route) => hold(route), { times: 1 });
  await pointAt(page.getByRole("button", toDo));
  await firstOptions.getByRole("button", { name: "Done", exact: true }).click();
  const delayed = await pending;
  expect(delayed.request().postDataJSON()).toEqual({
    expected: "todo",
    status: "done",
  });
  await pointAt(second.getByRole("button", toDo));
  await second
    .getByRole("toolbar", { name: "Task status" })
    .getByRole("button", { name: "In progress" })
    .click();
  await second.mouse.move(0, 0);
  await expect(second.getByRole("button", inProgress)).toBeVisible();
  const outcome = page.waitForResponse((response) =>
    response.url().endsWith("/task-status"),
  );
  await delayed.continue();
  expect((await outcome).status()).toBe(409);
  await expect(page.getByRole("alert")).toContainText(
    "changed in another window",
  );
  await page.mouse.move(0, 0);
  const current = page.getByRole("button", inProgress);
  await expect(current).toBeVisible();
  await pointAt(current);
  await firstOptions.getByRole("button", { name: "Done", exact: true }).click();
  await page.mouse.move(0, 0);
  await expect(page.getByRole("button", done)).toBeVisible();
  const saved: ChatDetail = await (await request.get(chatUrl)).json();
  expect(saved.notes[0]?.taskStatus).toBe("done");
  await second.close();
});

test("fits ten labels on the message and gives the picker a separate status row and one ordered column", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  const { open, chatUrl } = await openConversation(
    page,
    request,
    localApp.url,
    "Move inventory",
    [{ body: aboutTheBooking, status: "in_progress" }],
  );
  const current: ChatDetail = await (await request.get(chatUrl)).json();
  const configured = await request.patch(chatUrl, {
    data: {
      labelConfiguration: {
        revision: current.labelConfigurationRevision,
        labels: [
          ...current.labelDefinitions!.map(({ id, name, symbol }) => ({
            id,
            name,
            symbol,
            enabled: true,
          })),
          ...["Tasks", "Done", "Delivery", "Access"].map((name) => ({
            name,
            symbol: null,
            enabled: true,
          })),
        ],
      },
    },
  });
  expect(configured.ok()).toBe(true);
  const updated: ChatDetail = await configured.json();
  for (const { id } of updated.labelDefinitions!) {
    if (id === "todo") continue;
    const applied = await request.put(
      `${chatUrl}/notes/${current.notes[0]!.id}/labels/${id}`,
    );
    expect(applied.ok()).toBe(true);
  }
  await page.reload();
  await open.click();
  const row = page.locator(".message-row");
  const labels = row.locator(".message-labels");
  const ordinary = labels.locator(":scope > [data-label]");
  const tops = () =>
    ordinary.evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().y),
    );
  await expect(ordinary).toHaveCount(10);
  const initialTops = await tops();
  const initialFooterHeight = (await bounds(labels)).height;
  const markName = "Change task status, In progress";
  await pointAt(labels.getByRole("button", { name: markName }));
  await expect(
    labels.getByRole("toolbar", { name: "Task status" }),
  ).toBeInViewport({ ratio: 1 });
  expect(await tops()).toEqual(initialTops);
  expect((await bounds(labels)).height).toBe(initialFooterHeight);
  await captureControls(
    page,
    testInfo.outputPath("ten-labels.png"),
    row.locator(".message-bubble"),
    labels.getByRole("toolbar"),
  );
  await row.getByRole("button", { name: "Change labels" }).click();
  const picker = row.locator(".message-label-popover");
  await expect(picker.getByRole("checkbox")).toHaveCount(10);
  const choices = picker.getByRole("toolbar", { name: "Task status" });
  await expect(choices).toBeInViewport({ ratio: 1 });
  const boxes = await picker
    .locator(".message-label-choice")
    .evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, height: r.height };
      }),
    );
  const track = await bounds(choices);
  const composer = page.locator(".composer-wrap");
  const fadeHeight = await composer.evaluate((el) =>
    parseFloat(getComputedStyle(el, "::before").height),
  );
  const pickerBox = await bounds(picker);
  expect(pickerBox.y + pickerBox.height).toBeLessThanOrEqual(
    (await bounds(composer)).y - fadeHeight + 1,
  );
  expect(track.height).toBe(boxes[0]!.height);
  expect(track.y + track.height).toBeLessThan(boxes[0]!.y);
  for (const [i, box] of boxes.entries()) {
    expect(box.x).toBe(boxes[0]!.x);
    if (i > 0)
      expect(box.y).toBeGreaterThanOrEqual(
        boxes[i - 1]!.y + boxes[i - 1]!.height,
      );
  }
  const pin = picker.getByRole("checkbox", { name: "Pin" });
  expect(
    await choices
      .getByRole("button", { name: "In progress" })
      .evaluate((el) => getComputedStyle(el).fontSize),
  ).toBe(
    await pin.evaluate((el) => getComputedStyle(el.closest("label")!).fontSize),
  );
  await captureControls(
    page,
    testInfo.outputPath("right-edge-picker.png"),
    picker,
    choices,
    row.getByRole("button", { name: "Change labels" }),
  );
  const lastLabel = picker.getByRole("checkbox", {
    name: "Access",
    exact: true,
  });
  await lastLabel.scrollIntoViewIfNeeded();
  await expect(lastLabel).toBeInViewport({ ratio: 1 });
  await lastLabel.click();
  await expect(lastLabel).not.toBeChecked();
  await expect(ordinary).toHaveCount(9);
});
