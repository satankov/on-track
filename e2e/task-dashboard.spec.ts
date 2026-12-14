import type { APIRequestContext, Locator, Page } from "@playwright/test";
import type { TaskStatus } from "../src/domain/task-status.js";
import type { Chat, ChatDetail, Note } from "../src/domain/types.js";
import { expect, test } from "./fixtures.js";

async function conversation(
  request: APIRequestContext,
  url: string,
  title: string,
  parent?: Chat,
): Promise<Chat> {
  const endpoint = parent ? `/api/chats/${parent.id}/subthreads` : "/api/chats";
  const result = await request.post(url + endpoint, {
    data: parent ? { title } : { title, accent: "coral" },
  });
  expect(result.ok(), await result.text()).toBe(true);
  return result.json();
}

async function task(
  request: APIRequestContext,
  url: string,
  owner: Chat,
  body: string,
  status: TaskStatus,
  createdAt?: number,
): Promise<Note> {
  const notes = `${url}/api/chats/${owner.id}/notes`;
  const saved = await request.post(notes, {
    multipart: {
      body,
      ...(createdAt === undefined ? {} : { createdAt: String(createdAt) }),
    },
  });
  expect(saved.ok(), await saved.text()).toBe(true);
  const note: Note = await saved.json();
  const assigned = await request.put(`${notes}/${note.id}/task-status`, {
    data: { expected: null, status },
  });
  expect(assigned.ok(), await assigned.text()).toBe(true);
  return note;
}

function button(scope: Page | Locator, name: string | RegExp) {
  return scope.getByRole("button", { name, exact: typeof name === "string" });
}
const card = (page: Page, note: Note) =>
  page.locator(`article[data-card-id="${note.id}"]`);
const source = (page: Page, note: Note) =>
  button(card(page, note), /^Open message in /);
const openChat = (page: Page, chat: Chat) => button(page, `Open ${chat.title}`);
const clear = (page: Page) =>
  button(page.getByRole("main", { name: "Dashboard" }), "Clear selection");

function tokenColor(container: Locator, token: string) {
  return container.evaluate((el, name) => {
    const probe = document.createElement("span");
    probe.style.color = "var(" + name + ")";
    el.append(probe);
    const result = getComputedStyle(probe).color;
    probe.remove();
    return result;
  }, token);
}

async function savedStatus(
  request: APIRequestContext,
  url: string,
  note: Note,
) {
  const result = await request.get(`${url}/api/chats/${note.chatId}`);
  expect(result.ok()).toBe(true);
  const detail: ChatDetail = await result.json();
  return detail.notes.find((item) => item.id === note.id)?.taskStatus;
}

async function setView(page: Page, name: string) {
  await button(page, "View").click();
  await page.getByRole("checkbox", { name, exact: true }).check();
  await page.keyboard.press("Escape");
}

async function expectConcentricSegments(track: Locator, selected: Locator) {
  async function geometry(control: Locator) {
    await expect(control).toBeVisible();
    return control.evaluate((el) => {
      const style = getComputedStyle(el);
      const { width, height, top } = el.getBoundingClientRect();
      const half = Math.min(width, height) / 2;
      // CSS clamps a very large pill radius to half of its shorter side.
      const radius = style.borderTopLeftRadius.endsWith("%")
        ? Math.min(
            half,
            (2 * half * parseFloat(style.borderTopLeftRadius)) / 100,
          )
        : Math.min(half, parseFloat(style.borderTopLeftRadius));
      return {
        height,
        top,
        half,
        radius,
        shadow: style.boxShadow,
        widths: [
          style.borderTopWidth,
          style.borderRightWidth,
          style.borderBottomWidth,
          style.borderLeftWidth,
        ],
      };
    });
  }
  const [outer, inner] = await Promise.all([
    geometry(track),
    geometry(selected),
  ]);
  for (const shape of [outer, inner]) {
    expect(shape.shadow).toBe("none");
    expect(shape.widths).toEqual(["0px", "0px", "0px", "0px"]);
    expect(shape.half - shape.radius).toBeLessThan(1);
  }
  expect(
    Math.abs(outer.top + outer.height / 2 - inner.top - inner.height / 2),
  ).toBeLessThan(1);
  expect(
    Math.abs(outer.radius - inner.radius - (inner.top - outer.top)),
  ).toBeLessThan(1);
}

async function expectKeyboardOutline(control: Locator) {
  await expect(control).toBeFocused();
  const visible = await control.evaluate((el) => {
    const style = getComputedStyle(el);
    return (
      el.matches(":focus-visible") &&
      style.outlineStyle !== "none" &&
      parseFloat(style.outlineWidth) > 0
    );
  });
  expect(visible).toBe(true);
}

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop-chromium",
    "Dashboard is a desktop workspace.",
  );
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("retains the project rail and opens a card at its exact source", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  const url = localApp.url;
  const move = await conversation(request, url, "Riverside move");
  const child = await conversation(request, url, "Move day", move);
  const website = await conversation(request, url, "Website redesign");
  const deposit = await task(
    request,
    url,
    move,
    "Confirm the booking.",
    "todo",
  );
  const freight = await task(
    request,
    url,
    child,
    "Confirm the booking.",
    "in_progress",
  );
  const proof = await task(
    request,
    url,
    website,
    "Proof the contact page.",
    "todo",
  );
  await task(
    request,
    url,
    website,
    "Send the approved logo to the designer.",
    "done",
  );
  const handover = await task(
    request,
    url,
    child,
    "Print two copies of the key handover sheet.",
    "todo",
  );
  expect(
    (
      await request.put(
        `${url}/api/chats/${child.id}/notes/${handover.id}/labels/attention`,
      )
    ).ok(),
  ).toBe(true);
  expect(
    (
      await request.patch(`${url}/api/preferences`, { data: { theme: "dark" } })
    ).ok(),
  ).toBe(true);
  await page.goto(url);
  const dash = button(page, "Dashboard");
  await dash.click();
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
  for (const note of [deposit, freight, proof])
    await expect(card(page, note)).toBeVisible();
  await expect(clear(page)).toHaveCount(0);
  await page.screenshot({
    path: testInfo.outputPath("dashboard-dark.png"),
    animations: "disabled",
  });

  await openChat(page, move).click();
  await button(page, "Chats").click();
  await openChat(page, move).click();
  await expect(openChat(page, child)).toBeVisible();
  const rootRow = page.locator(`[data-project-row="${move.id}"]`);
  const childRow = page.locator(`[data-project-row="${child.id}"]`);
  await expect(
    rootRow.getByRole("button", { name: /clear selection/i }),
  ).toHaveCount(0);
  await expect(openChat(page, move)).toHaveAttribute("aria-current", "page");
  await page.mouse.move(0, 0);
  await expect(rootRow).toHaveCSS(
    "background-color",
    await tokenColor(rootRow, "--current"),
  );
  expect(
    await rootRow.evaluate((row) => getComputedStyle(row, "::after").content),
  ).toBe("none");
  expect(
    await childRow.evaluate(
      (row) => getComputedStyle(row, "::before").borderLeftStyle,
    ),
  ).toBe("solid");
  await expect(childRow).not.toHaveCSS(
    "background-color",
    await tokenColor(rootRow, "--branch"),
  );
  const frame = async () =>
    Promise.all(
      [rootRow, childRow, page.locator(".rail-header"), dash].map((el) =>
        el.boundingBox(),
      ),
    );
  const original = await frame();
  const tools = page.locator(".project-rail .rail-tools");
  await expect(tools).toHaveCSS("height", "38px");
  // Only the conversation rows move up when leaving the Chats search toolbar.
  const dashboardFrame = original.map((box, index) =>
    box && index < 2 ? { ...box, y: box.y - 38 } : box,
  );
  await dash.click();
  await expect(clear(page)).toHaveAttribute("title", new RegExp(move.title));
  await expect(
    page
      .locator(".project-rail")
      .getByRole("button", { name: /clear selection/i }),
  ).toHaveCount(0);
  await expect(tools).toHaveCount(0);
  expect(await frame()).toEqual(dashboardFrame);
  await expect(openChat(page, child)).toHaveAccessibleDescription(
    /Included in the selected project/,
  );
  await expect(childRow).toHaveCSS(
    "background-color",
    await tokenColor(rootRow, "--branch"),
  );
  await expect(openChat(page, child)).not.toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.locator(".scope-line")).toContainText("Main + 1 subthread");
  await openChat(page, move).click();
  await expect(childRow).toHaveCount(0);
  await expect(page.locator(".scope-line")).toContainText("Main + 1 subthread");
  await expect(card(page, freight)).toBeVisible();
  await openChat(page, move).click();
  await expect(card(page, proof)).toHaveCount(0);
  await expect(card(page, deposit)).toBeVisible();
  await openChat(page, child).click();
  await expect(clear(page)).toHaveAttribute("title", new RegExp(child.title));
  await expect(openChat(page, child)).not.toHaveAccessibleDescription(
    /Included in the selected project/,
  );
  await expect(card(page, deposit)).toHaveCount(0);
  await button(page, "Chats").click();
  await expect(openChat(page, move)).toHaveAttribute("aria-current", "page");
  await expect(
    page.locator(`.message-row[data-note-id="${deposit.id}"]`),
  ).toBeVisible();
  await dash.click();
  await expect(clear(page)).toHaveAttribute("title", new RegExp(child.title));
  await expect(openChat(page, child)).not.toHaveAccessibleDescription(
    /Included in the selected project/,
  );
  await source(page, freight).press("Enter");
  await expect(
    page.locator(`.message-row[data-note-id="${freight.id}"]`),
  ).toBeFocused();
  await page.goBack();
  await expect(source(page, freight)).toBeFocused();
  await expect(clear(page)).toHaveAttribute("title", new RegExp(child.title));
  await expect(openChat(page, child)).not.toHaveAccessibleDescription(
    /Included in the selected project/,
  );
  await expect(card(page, proof)).toHaveCount(0);
  await clear(page).press("Enter");
  await expect(button(page, "View")).toBeFocused();
  await expect(clear(page)).toHaveCount(0);
  await expect(card(page, proof)).toBeVisible();
  await expect(openChat(page, child)).toBeVisible();
  await button(page, "Chats").click();
  await expect(
    page.locator(`.message-row[data-note-id="${freight.id}"]`),
  ).toBeVisible();
});

test("a board move updates its source in another window and a chat edit returns to the board", async ({
  page,
  context,
  request,
  localApp,
}) => {
  const url = localApp.url;
  const move = await conversation(request, url, "December handover");
  const child = await conversation(request, url, "Loading bay", move);
  const website = await conversation(request, url, "December site");
  const lift = await task(
    request,
    url,
    child,
    "Reserve the service lift.",
    "todo",
  );
  // Existing assignments stay editable when a conversation stops accepting new tasks.
  expect(
    (
      await request.patch(`${url}/api/chats/${child.id}`, {
        data: { enabledLabels: [] },
      })
    ).ok(),
  ).toBe(true);
  await task(request, url, website, "Fix the booking form.", "in_progress");
  await page.goto(url);
  await button(page, "Dashboard").click();
  await openChat(page, move).click();
  const chat = await context.newPage();
  await chat.goto(url);
  await openChat(chat, move).click();
  await openChat(chat, child).click();
  const row = chat.locator(`.message-row[data-note-id="${lift.id}"]`);
  const boardMark = button(card(page, lift), "Change task status, To do");
  await boardMark.press("Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(button(row, "Change task status, In progress")).toBeVisible();

  await button(row, "Change task status, In progress").press("Home");
  await chat.keyboard.press("Enter");
  await expect(
    button(card(page, lift), "Change task status, To do"),
  ).toBeVisible();
  await clear(page).click();
  await setView(page, "Split rows by project");
  const grip = button(card(page, lift), /^Move task/);
  const groupedCell = (title: string) =>
    page
      .getByRole("region", { name: `${title} tasks`, exact: true })
      .locator('[data-lane="done"]');
  // Previous projects in this worker can leave the grip inside the scroll edge.
  await card(page, lift).evaluate((el) =>
    el.scrollIntoView({ block: "center" }),
  );
  await grip.dragTo(groupedCell(website.title));
  await expect(card(page, lift)).toBeVisible();
  expect(await savedStatus(request, url, lift)).toBe("todo");
  await grip.dragTo(groupedCell(move.title));
  await expect(card(page, lift)).toHaveCount(0);
  // The second window still has its keyboard status selector expanded.
  const chatChoices = row.getByRole("toolbar", { name: "Task status" });
  await expect(button(chatChoices, "Done")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(await savedStatus(request, url, lift)).toBe("done");
  const done = button(page, /^Done, \d+ tasks?$/);
  await expect(done).toHaveAttribute("aria-expanded", "false");
  await done.click();
  await expect(
    groupedCell(move.title).locator(`[data-card-id="${lift.id}"]`),
  ).toHaveCount(1);
  await button(card(page, lift), "Change task status, Done").press("End");
  await page.keyboard.press("Enter");
  await expect(card(page, lift)).toHaveCount(0);
  await expect(chatChoices).toHaveCount(0);
  await expect(button(row, /^Change task status,/)).toHaveCount(0);
  await expect(row).toContainText(lift.body);
  expect(await savedStatus(request, url, lift)).toBeNull();
});

test("each tab remembers its own tree, selection, board page and conversation state", async ({
  page,
  request,
  localApp,
}) => {
  const url = localApp.url;
  const stock = await conversation(request, url, "Stock check");
  const room = await conversation(request, url, "Stockroom", stock);
  const print = await conversation(request, url, "Print delivery");
  const desk = await conversation(request, url, "Packing desk", print);
  const invoice = await task(
    request,
    url,
    desk,
    "Print the dispatch invoice.",
    "todo",
  );
  for (let i = 1; i <= 24; i++)
    await task(request, url, room, `Verified stock line ${i}.`, "done");
  await page.goto(url);
  const dash = button(page, "Dashboard");
  const chats = button(page, "Chats");
  await dash.click();
  await openChat(page, stock).click();
  await openChat(page, room).click();
  await setView(page, "Split rows by project");
  const done = button(page, "Done, 24 tasks");
  await done.click();
  await button(page, "Show 4 more").press("Enter");
  const completions = page.locator('[data-lane="done"] article[data-card-id]');
  await expect(completions).toHaveCount(24);
  const boardScroll = page.locator(".board-lanes[data-grouped]");
  const scroll = await boardScroll.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
    return el.scrollTop;
  });
  expect(scroll).toBeGreaterThan(100);

  await chats.click();
  await expect(openChat(page, stock)).toHaveAttribute("aria-expanded", "false");
  await expect(openChat(page, room)).toHaveCount(0);
  await openChat(page, print).click();
  await openChat(page, desk).click();
  // The former conversation remains usable until the requested detail read resolves.
  await expect(
    page.locator(`.message-row[data-note-id="${invoice.id}"]`),
  ).toBeVisible();
  const filters = page.getByRole("navigation", { name: "History filters" });
  const tasks = button(filters, /^Tasks,/);
  await tasks.press("Enter");
  const draft = page.getByRole("textbox", { name: "Add a note" });
  await draft.fill("Check the pallet count before sending.");
  await expect(tasks).toHaveAttribute("aria-pressed", "true");
  await dash.click();
  await expect(clear(page)).toHaveAttribute("title", new RegExp(room.title));
  await expect(openChat(page, stock)).toHaveAttribute("aria-expanded", "true");
  await expect(openChat(page, room)).toBeVisible();
  await expect(openChat(page, print)).toHaveAttribute("aria-expanded", "false");
  await expect(openChat(page, desk)).toHaveCount(0);
  await expect(done).toHaveAttribute("aria-expanded", "true");
  await expect(completions).toHaveCount(24);
  expect(await boardScroll.evaluate((el) => el.scrollTop)).toBe(scroll);
  await chats.click();
  await expect(openChat(page, desk)).toHaveAttribute("aria-current", "page");
  await expect(openChat(page, stock)).toHaveAttribute("aria-expanded", "false");
  await expect(openChat(page, room)).toHaveCount(0);
  await expect(
    page.locator(`.message-row[data-note-id="${invoice.id}"]`),
  ).toBeVisible();
  await expect(tasks).toHaveAttribute("aria-pressed", "true");
  await expect(draft).toHaveValue("Check the pallet count before sending.");
});

test("restores the separate rail scroll positions and the message being read in Chats", async ({
  page,
  request,
  localApp,
}) => {
  const url = localApp.url;
  await page.setViewportSize({ width: 1024, height: 640 });
  const dispatch = await conversation(request, url, "Dispatch log");
  expect((await request.put(`${url}/api/chats/${dispatch.id}/pin`)).ok()).toBe(
    true,
  );
  for (let n = 1; n <= 22; n++)
    await conversation(request, url, `Delivery route ${n}`);
  for (let n = 1; n <= 45; n++) {
    const saved = await request.post(`${url}/api/chats/${dispatch.id}/notes`, {
      multipart: {
        body: `Dispatch ${n}: confirmed receipt with the drop-off coordinator.`,
      },
    });
    expect(saved.ok(), await saved.text()).toBe(true);
  }
  await task(
    request,
    url,
    dispatch,
    "Review tomorrow’s delivery windows.",
    "todo",
  );
  await page.goto(url);
  await openChat(page, dispatch).click();
  const history = page.getByRole("region", {
    name: dispatch.title + " messages",
  });
  await expect(history.locator("[data-note-id]")).toHaveCount(46);
  const rail = page.locator(".project-list");
  const position = (el: Locator) => el.evaluate((node) => node.scrollTop);

  async function scrollPartway(area: Locator, fraction: number) {
    const result = await area.evaluate(async (el, ratio) => {
      const maximum = el.scrollHeight - el.clientHeight;
      el.scrollTop = Math.round(maximum * ratio);
      // Let the browser dispatch scroll and persist the reading position before switching.
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      return { offset: el.scrollTop, maximum };
    }, fraction);
    expect(result.offset).toBeGreaterThan(50);
    expect(result.maximum - result.offset).toBeGreaterThan(50);
    return result.offset;
  }
  const firstFullyVisible = () =>
    history.evaluate((el) => {
      const bounds = el.getBoundingClientRect();
      return Array.from(
        el.querySelectorAll<HTMLElement>("[data-note-id]"),
      ).find((row) => {
        const rect = row.getBoundingClientRect();
        return rect.top >= bounds.top && rect.bottom <= bounds.bottom;
      })?.dataset.noteId;
    });
  const readingPosition = await scrollPartway(history, 0.45);
  const readingMessage = await firstFullyVisible();
  expect(readingMessage).toBeTruthy();
  const chatRail = await scrollPartway(rail, 0.25);
  const dash = button(page, "Dashboard");
  const chats = button(page, "Chats");
  await dash.click();
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
  const dashboardRail = await scrollPartway(rail, 0.8);
  expect(dashboardRail - chatRail).toBeGreaterThan(100);
  await chats.click();
  await expect(history).toBeVisible();
  await expect.poll(() => position(rail)).toBeCloseTo(chatRail, 0);
  await expect.poll(() => position(history)).toBeCloseTo(readingPosition, 0);
  expect(await firstFullyVisible()).toBe(readingMessage);
  await dash.click();
  await expect.poll(() => position(rail)).toBeCloseTo(dashboardRail, 0);
});

test("resolves a moved source by message ID and recovers when a source has been deleted", async ({
  page,
  request,
  localApp,
}) => {
  const url = localApp.url;
  const first = await conversation(request, url, "Original notes");
  const second = await conversation(request, url, "Working notes");
  const moved = await task(
    request,
    url,
    first,
    "Verify the revised schedule.",
    "in_progress",
  );
  const removed = await task(
    request,
    url,
    first,
    "Check the superseded schedule.",
    "todo",
  );
  await page.goto(url);
  await button(page, "Dashboard").click();
  await expect(card(page, moved)).toBeVisible();
  // Change ownership while this window still shows its last successful read.
  const transfer = await request.post(
    `${url}/api/chats/${first.id}/notes/batch`,
    {
      data: {
        action: "move",
        noteIds: [moved.id],
        destinationChatId: second.id,
      },
    },
  );
  expect(transfer.ok(), await transfer.text()).toBe(true);
  await source(page, moved).click();
  await expect(page.locator(".chat-heading h1")).toContainText(second.title);
  await expect(
    page.locator(`.message-row[data-note-id="${moved.id}"]`),
  ).toBeFocused();
  await page.goBack();
  await expect(source(page, moved)).toBeFocused();
  const deletion = await request.delete(
    `${url}/api/chats/${first.id}/notes/${removed.id}`,
  );
  expect(deletion.ok()).toBe(true);
  await source(page, removed).click();
  await expect(page.getByRole("main", { name: "Dashboard" })).toBeVisible();
  await expect(
    page.getByRole("alert").filter({ hasText: /source message/i }),
  ).toBeVisible();
  await expect(card(page, removed)).toHaveCount(0);
  await button(page, /^Retry/).click();
  await expect(
    page.getByRole("alert").filter({ hasText: /source message/i }),
  ).toHaveCount(0);
  await expect(source(page, moved)).toBeVisible();
});

test("orders cards by the pinned chat tree, toggles sort direction and remembers the view", async ({
  page,
  request,
  localApp,
}) => {
  const url = localApp.url;
  const move = await conversation(request, url, "Pinned restoration");
  const regular = await conversation(request, url, "Packing list", move);
  const pinned = await conversation(request, url, "Keys and access", move);
  const web = await conversation(request, url, "Unpinned restoration");
  const date = Date.UTC(2025, 11, 1);
  const main = await task(
    request,
    url,
    move,
    "Review the delivery queue.",
    "todo",
    date + 10,
  );
  const keys = await task(
    request,
    url,
    pinned,
    "Hand over the keys.",
    "todo",
    date + 20,
  );
  const pack = await task(
    request,
    url,
    regular,
    "Wrap the equipment.",
    "todo",
    date + 30,
  );
  const proof = await task(
    request,
    url,
    web,
    "Check the restoration page.",
    "todo",
    date + 40,
  );
  expect((await request.put(`${url}/api/chats/${move.id}/pin`)).ok()).toBe(
    true,
  );
  expect((await request.put(`${url}/api/chats/${pinned.id}/pin`)).ok()).toBe(
    true,
  );
  expect(
    (
      await request.put(
        `${url}/api/chats/${regular.id}/notes/${pack.id}/labels/attention`,
      )
    ).ok(),
  ).toBe(true);
  await page.goto(url);
  await button(page, "Dashboard").click();
  const ids = [main.id, keys.id, pack.id, proof.id];
  const visibleOrder = () =>
    page
      .locator('[data-lane="todo"] article[data-card-id]')
      .evaluateAll(
        (cards, ours) =>
          cards
            .map((el) => el.getAttribute("data-card-id"))
            .filter((id) => id !== null && ours.includes(id)),
        ids,
      );
  await expect.poll(visibleOrder).toEqual(ids);
  const sort = button(page, "Sort");
  await sort.hover();
  const choices = page.getByRole("toolbar", { name: "Sort tasks" });
  await expect(choices.getByRole("button")).toHaveText([
    "Default",
    "Attention",
    "Date",
  ]);
  await button(choices, "Attention").click();
  await expect
    .poll(visibleOrder)
    .toEqual([pack.id, main.id, keys.id, proof.id]);
  await button(choices, "Attention").click();
  await expect
    .poll(visibleOrder)
    .toEqual([main.id, keys.id, proof.id, pack.id]);
  await button(choices, "Date").click();
  await expect.poll(visibleOrder).toEqual([...ids].reverse());
  await button(choices, "Date").click();
  await expect.poll(visibleOrder).toEqual(ids);
  await setView(page, "Compact view");
  await setView(page, "Split rows by project");
  await page.reload();
  await button(page, "Dashboard").click();
  await expect(
    page.getByRole("region", { name: `${move.title} tasks`, exact: true }),
  ).toBeVisible();
  await sort.hover();
  await expect(button(choices, "Date")).toHaveAttribute("aria-pressed", "true");
  await button(page, "View").click();
  await expect(
    page.getByRole("checkbox", { name: "Compact view" }),
  ).toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: "Split rows by project" }),
  ).toBeChecked();
});

test("groups compact Markdown tasks by project and subthread while preserving their exact sources", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  const url = localApp.url;
  const project = await conversation(request, url, "Print production");
  const proofDesk = await conversation(request, url, "Proof desk", project);
  const packing = await conversation(request, url, "Packing room", project);
  const main = await task(
    request,
    url,
    project,
    "Confirm the print slot.",
    "todo",
  );
  const proof = await task(
    request,
    url,
    proofDesk,
    "Send **press proof** by *Friday* using `A4` and [design notes](https://example.test/notes).",
    "in_progress",
  );
  await task(request, url, packing, "Collect the printed copies.", "todo");
  await page.goto(url);
  await openChat(page, project).click();
  await openChat(page, proofDesk).click();
  const message = page.locator(`.message-row[data-note-id="${proof.id}"]`);
  const readingSize = await message
    .locator(".note-body")
    .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  await button(page, "Dashboard").click();
  await expect(clear(page)).toHaveCount(0);
  const mainPath = card(page, main).locator(".board-card-path");
  const childPath = card(page, proof).locator(".board-card-path");
  await expect(mainPath).toHaveText(project.title + " / Main");
  await expect(childPath).toHaveText(project.title + " / " + proofDesk.title);
  const excerpt = card(page, proof).locator(".board-card-excerpt");
  await expect(excerpt.locator("strong")).toHaveText("press proof");
  await expect(excerpt.locator("em")).toHaveText("Friday");
  await expect(excerpt.locator("code")).toHaveText("A4");
  await expect(excerpt).toContainText("design notes");
  await expect(excerpt.locator("a,input,button")).toHaveCount(0);
  expect(
    await excerpt.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
  ).toBeLessThan(readingSize);
  const view = button(page, "View");
  const grouped = page.getByRole("checkbox", { name: "Split rows by project" });
  const byOwner = page.getByRole("checkbox", { name: "Split by subthread" });
  await view.click();
  expect((await byOwner.isVisible()) && (await byOwner.isEnabled())).toBe(
    false,
  );
  await page.getByRole("checkbox", { name: "Compact view" }).check();
  await grouped.check();
  await expect(page.locator(".board-project-title").first()).toBeVisible();
  expect(
    await page
      .locator(".board-project-title")
      .first()
      .evaluate((element) => getComputedStyle(element, "::before").content),
  ).toBe("none");
  await expect(byOwner).toBeVisible();
  await expect(mainPath).toBeHidden();
  await expect(childPath).toHaveText(proofDesk.title);
  await byOwner.check();
  await page.keyboard.press("Escape");

  const ownerRow = (name: string) =>
    page.getByRole("region", {
      name: `${project.title} / ${name} tasks`,
      exact: true,
    });
  const mainRow = ownerRow("Main");
  const proofRow = ownerRow(proofDesk.title);
  await expect(
    mainRow.getByRole("heading", { name: "Main", exact: true }),
  ).toBeVisible();
  await expect(
    proofRow.getByRole("heading", { name: proofDesk.title, exact: true }),
  ).toBeVisible();
  await expect(proofRow.locator(`[data-card-id="${proof.id}"]`)).toBeVisible();
  await expect(childPath).toBeHidden();
  await expect(source(page, proof)).toHaveAccessibleName(
    new RegExp(
      "^Open message in " + project.title + " / " + proofDesk.title + ":",
    ),
  );
  await expect(excerpt).toHaveCSS("-webkit-line-clamp", "1");
  await page.screenshot({
    path: testInfo.outputPath("dashboard-subthread-rows.png"),
    animations: "disabled",
  });
  await page.reload();
  await expect(proofRow).toBeVisible();
  await view.click();
  for (const box of [
    grouped,
    byOwner,
    page.getByRole("checkbox", { name: "Compact view" }),
  ])
    await expect(box).toBeChecked();
  await page.keyboard.press("Escape");
  // A status move can never transfer a note into a sibling conversation.
  const grip = button(card(page, proof), /^Move task/);
  // Bring both drops fully into view before pressing the grip. Scrolling during
  // pointer-down can cancel Chromium’s native drag before it begins.
  await proofRow.evaluate((row) =>
    row.scrollIntoView({ block: "center", behavior: "instant" }),
  );
  await grip.dragTo(ownerRow(packing.title).locator('[data-lane="done"]'));
  await expect(
    proofRow.locator('[data-lane="in_progress"] article'),
  ).toContainText("press proof");
  expect(await savedStatus(request, url, proof)).toBe("in_progress");
  await grip.dragTo(proofRow.locator('[data-lane="done"]'));
  await expect(card(page, proof)).toHaveCount(0);
  expect(await savedStatus(request, url, proof)).toBe("done");
  await button(page, /^Done, \d+ tasks?$/).press("Enter");
  const completed = proofRow.locator('[data-lane="done"]');
  await expect(completed.locator(`[data-card-id="${proof.id}"]`)).toBeVisible();
  await button(card(page, proof), "Change task status, Done").press("Home");
  await page.keyboard.press("Enter");
  await expect(proofRow.locator('[data-lane="todo"] article')).toContainText(
    "press proof",
  );
  await source(page, proof).press("Enter");
  await expect(message).toBeFocused();
  await page.goBack();
  await expect(source(page, proof)).toBeFocused();
  await expect(proofRow).toBeVisible();
});

test("highlights the workspace and Clear selection while keeping Sort and View neutral", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  const url = localApp.url;
  const project = await conversation(request, url, "Studio handover");
  const other = await conversation(request, url, "Studio drawings");
  await task(request, url, project, "Collect the signed inventory.", "todo");
  await task(
    request,
    url,
    other,
    "Check the final measurements.",
    "in_progress",
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(url);
  await button(page, "Dashboard").click();
  await button(page, "Sort").hover();
  await button(
    page.getByRole("toolbar", { name: "Sort tasks" }),
    "Date",
  ).click();
  await setView(page, "Compact view");
  const dash = button(page, "Dashboard");
  const view = button(page, "View");
  const sort = button(page, "Sort");
  const color = (el: Element) => getComputedStyle(el).color;
  for (const theme of ["light", "neutral", "dark"]) {
    expect(
      (await request.patch(`${url}/api/preferences`, { data: { theme } })).ok(),
    ).toBe(true);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await dash.click();
    await openChat(page, project).click();
    const heading = page.getByRole("heading", {
      name: "Dashboard",
      exact: true,
    });
    await heading.hover();
    await expect(
      page
        .locator(".project-rail")
        .getByRole("button", { name: /clear selection/i }),
    ).toHaveCount(0);
    const shell = page.locator(".app-shell");
    const action = await tokenColor(shell, "--button-primary");
    const current = await tokenColor(shell, "--current");
    const currentInk = await tokenColor(shell, "--current-ink");
    await expect(page.locator(".workspace-switch-thumb")).toHaveCSS(
      "background-color",
      action,
    );
    await expect(dash).toHaveCSS(
      "color",
      await tokenColor(shell, "--on-action"),
    );
    for (const control of [view, sort]) {
      await expect(control).toHaveCSS(
        "color",
        await tokenColor(shell, "--ink"),
      );
      await expect(control).toHaveCSS(
        "background-color",
        await tokenColor(shell, "--paper"),
      );
    }
    await expect(clear(page)).toHaveCSS("color", currentInk);
    await expect(clear(page)).toHaveCSS("background-color", current);
    await expect(clear(page)).toHaveAttribute(
      "title",
      new RegExp(project.title),
    );
    await expect(clear(page)).toHaveAttribute(
      "title",
      /all (?:threads|projects)/i,
    );
    await view.focus();
    await page.keyboard.press("Tab");
    await expect(clear(page)).toBeFocused();
    const viewBox = await view.boundingBox();
    const clearBox = await clear(page).boundingBox();
    expect(clearBox!.y + clearBox!.height / 2).toBeCloseTo(
      viewBox!.y + viewBox!.height / 2,
      0,
    );
    expect(clearBox!.x - (viewBox!.x + viewBox!.width)).toBeGreaterThanOrEqual(
      0,
    );
    expect(clearBox!.x - (viewBox!.x + viewBox!.width)).toBeLessThan(20);
    const title = openChat(page, project).locator("strong");
    expect(await title.evaluate(color)).toBe(currentInk);
    expect(
      await openChat(page, other).locator("strong").evaluate(color),
    ).not.toBe(currentInk);
    const row = page.locator(`[data-project-row="${project.id}"]`);
    await expect(row).toHaveCSS("background-color", current);
    await row.hover();
    await expect(row).toHaveCSS(
      "background-color",
      await tokenColor(shell, "--current-hover"),
    );
  }
  const thumb = page.locator(".workspace-switch-thumb");
  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 768 });
    const rail = await page.locator(".project-rail").boundingBox();
    const capsule = await page.locator(".workspace-switch").boundingBox();
    const track = await page.locator(".workspace-switch-track").boundingBox();
    const thumbBox = await thumb.boundingBox();
    expect(rail && capsule && track && thumbBox).toBeTruthy();
    const geometry = [dash, button(page, "Chats"), button(page, "Settings")];
    const glyphs = await Promise.all(
      geometry.map((x) => x.locator("svg").boundingBox()),
    );
    const [left, middle, right] = glyphs.map((box) => {
      expect(box!.width).toBe(20);
      expect(box!.height).toBe(20);
      return box!.x + box!.width / 2;
    });
    const rightInset = rail!.x + rail!.width - (capsule!.x + capsule!.width);
    expect(rightInset).toBeGreaterThanOrEqual(9);
    expect(rightInset).toBeLessThanOrEqual(21);
    const relativeWidth = capsule!.width / rail!.width;
    expect(relativeWidth).toBeGreaterThanOrEqual(0.5);
    expect(relativeWidth).toBeLessThanOrEqual(0.62);
    expect(left - track!.x).toBeGreaterThan(20);
    expect(track!.x + track!.width - right).toBeGreaterThan(20);
    expect(middle).toBeCloseTo((left + right) / 2, 0);
    expect(thumbBox!.width).toBeGreaterThan(thumbBox!.height);
    expect(
      await thumb.evaluate((el) =>
        getComputedStyle(el)
          .transitionDuration.split(",")
          .every((v) => parseFloat(v) === 0),
      ),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`dashboard-scoped-${width}.png`),
      animations: "disabled",
    });
  }
  await page.setViewportSize({ width: 803, height: 768 });
  await sort.hover();
  await expect(page.getByRole("toolbar", { name: "Sort tasks" })).toBeVisible();
  const clearBounds = await clear(page).boundingBox();
  const boardBounds = await page
    .getByRole("main", { name: "Dashboard" })
    .boundingBox();
  expect(clearBounds!.x + clearBounds!.width).toBeLessThanOrEqual(
    boardBounds!.x + boardBounds!.width,
  );
  await page.emulateMedia({ forcedColors: "active" });
  await sort.focus();
  await sort.press("End");
  await expect(
    button(page.getByRole("toolbar", { name: "Sort tasks" }), "Date"),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(sort).toBeFocused();
});

test("uses concentric borderless segments for workspaces, Sort and both Tasks selectors with visible keyboard focus", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  const url = localApp.url;
  const project = await conversation(request, url, "Control dimensions");
  const note = await task(
    request,
    url,
    project,
    "Review the catalogue proof.",
    "todo",
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(url);
  const switcher = page.getByRole("navigation", { name: "Workspaces" });
  const chats = button(switcher, "Chats");
  await chats.press("End");
  await expectKeyboardOutline(button(switcher, "Settings"));
  await expectConcentricSegments(
    switcher,
    switcher.locator(".workspace-switch-thumb"),
  );
  await switcher.screenshot({
    path: testInfo.outputPath("workspace-switch.png"),
  });
  await openChat(page, project).click();
  const row = page.locator(`.message-row[data-note-id="${note.id}"]`);
  await button(row, "Change task status, To do").press("Home");
  const inline = row.getByRole("toolbar", { name: "Task status" });
  await expectKeyboardOutline(button(inline, "To do"));
  await expectConcentricSegments(inline, inline.locator(".task-status-thumb"));
  await inline.screenshot({
    path: testInfo.outputPath("message-status-segments.png"),
  });
  await page.keyboard.press("Escape");

  const filters = page.getByRole("navigation", { name: "History filters" });
  await button(filters, /^Tasks,/).press("Home");
  const statuses = filters.getByRole("toolbar", { name: "Filter tasks" });
  const todo = button(statuses, "To do");
  await todo.press("Enter");
  await expect(todo).toHaveAttribute("aria-pressed", "true");
  await expectKeyboardOutline(todo);
  await expectConcentricSegments(statuses, todo);
  await statuses.screenshot({
    path: testInfo.outputPath("history-task-segments.png"),
  });
  await button(switcher, "Dashboard").click();
  const sort = button(page, "Sort");
  await sort.press("End");
  const choices = page.getByRole("toolbar", { name: "Sort tasks" });
  const date = button(choices, "Date");
  await date.press("Enter");
  await expect(date).toHaveAttribute("aria-pressed", "true");
  await expectKeyboardOutline(date);
  await expectConcentricSegments(choices, date);
  await choices.screenshot({
    path: testInfo.outputPath("board-sort-segments.png"),
  });
});

test("holds the Done total folded and reveals twenty completions per page", async ({
  page,
  request,
  localApp,
}) => {
  const url = localApp.url;
  const root = await conversation(request, url, "Completed inventory");
  const child = await conversation(request, url, "Inventory room", root);
  // Keep the page boundary inside a conversation as well as across the thread tree.
  for (let index = 0; index < 53; index++) {
    await task(
      request,
      url,
      index < 14 ? root : child,
      `Inventory line ${String(index + 1).padStart(2, "0")}`,
      "done",
    );
  }
  await page.goto(url);
  await button(page, "Dashboard").click();
  await openChat(page, root).click();
  const done = button(page, "Done, 53 tasks");
  const completed = page.locator('[data-lane="done"] article[data-card-id]');
  await expect(done).toHaveAttribute("aria-expanded", "false");
  await expect(completed).toHaveCount(0);
  await done.click();
  await expect(completed).toHaveCount(20);
  await button(page, "Show 20 more").press("Space");
  await expect(completed).toHaveCount(40);
  await expect(button(completed.nth(20), /^Open message in /)).toBeFocused();
  await setView(page, "Split rows by project");
  await button(page, "Show 13 more").press("Enter");
  await expect(completed).toHaveCount(53);
  expect(
    new Set(
      await completed.evaluateAll((els) =>
        els.map((el) => el.getAttribute("data-card-id")),
      ),
    ).size,
  ).toBe(53);
});

test("reveals the rail surface from the left and can reverse during the transition", async ({
  page,
  localApp,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(localApp.url);
  await button(page, "Dashboard").click();
  await button(page, "Chats").click();
  const layer = page.locator(".dashboard-layer");
  await expect(layer).toHaveCSS("visibility", "hidden");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const midpoint = await layer.evaluate(
    (panel) =>
      new Promise<{
        right: number;
        left: number;
        railEdge: number;
        panelEdge: number;
        matchesRail: boolean;
      }>((resolve) => {
        function sample(event: TransitionEvent) {
          if (event.propertyName !== "clip-path") return;
          panel.removeEventListener("transitionrun", sample);
          const animation = panel
            .getAnimations()
            .find(
              (effect) =>
                effect instanceof CSSTransition &&
                effect.transitionProperty === "clip-path",
            )!;
          animation.pause();
          animation.currentTime =
            Number(animation.effect!.getComputedTiming().duration) / 2;
          const style = getComputedStyle(panel);
          const sides = style.clipPath.match(/[-.\d]+(?=%|px)/g)!.map(Number);
          const rail = document.querySelector<HTMLElement>(".project-rail")!;
          const result = {
            right: sides[1] ?? sides[0],
            left: sides[3] ?? sides[1] ?? sides[0],
            railEdge: rail.getBoundingClientRect().right,
            panelEdge: panel.getBoundingClientRect().left,
            matchesRail:
              style.backgroundColor === getComputedStyle(rail).backgroundColor,
          };
          document
            .querySelector<HTMLButtonElement>(
              '.workspace-switch [aria-label="Chats"]',
            )!
            .click();
          resolve(result);
        }
        panel.addEventListener("transitionrun", sample);
        document
          .querySelector<HTMLButtonElement>(
            '.workspace-switch [aria-label="Dashboard"]',
          )!
          .click();
      }),
  );
  expect(midpoint.right).toBeGreaterThan(0);
  expect(midpoint.right).toBeLessThan(100);
  expect(midpoint.left).toBe(0);
  expect(midpoint.railEdge).toBe(midpoint.panelEdge);
  expect(midpoint.matchesRail).toBe(true);
  await expect(layer).toHaveCSS("visibility", "hidden");
  await expect(button(page, "Chats")).toHaveAttribute("aria-current", "page");
});

test("keeps the board keyboard reachable at actual 200% desktop browser zoom", async ({
  playwright,
  request,
  localApp,
}, testInfo) => {
  const url = localApp.url;
  const project = await conversation(request, url, "Large type review");
  const action = await task(
    request,
    url,
    project,
    "Confirm the review date.",
    "in_progress",
  );
  const context = await playwright.chromium.launchPersistentContext(
    testInfo.outputPath("zoom-profile"),
    {
      channel: "chromium",
      headless: true,
      viewport: { width: 1024, height: 768 },
    },
  );
  try {
    const settings = await context.newPage();
    await settings.goto("chrome://settings/appearance");
    await settings.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const chrome = (
            window as unknown as {
              chrome: {
                settingsPrivate: {
                  setDefaultZoom: (zoom: number, saved: () => void) => void;
                };
                runtime: { lastError?: { message: string } };
              };
            }
          ).chrome;
          chrome.settingsPrivate.setDefaultZoom(2, () =>
            chrome.runtime.lastError
              ? reject(new Error(chrome.runtime.lastError.message))
              : resolve(),
          );
        }),
    );
    const page = await context.newPage();
    await page.goto(url);
    await expect
      .poll(() => page.evaluate(() => window.devicePixelRatio))
      .toBe(2);
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(512);
    await button(page, "Dashboard").press("Enter");
    const sort = button(page, "Sort");
    await sort.press("End");
    const choice = button(
      page.getByRole("toolbar", { name: "Sort tasks" }),
      "Date",
    );
    await expect(choice).toBeFocused();
    await expect(choice).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await button(page, "View").press("Enter");
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("checkbox", { name: "Compact view" }),
    ).toBeFocused();
    await page.keyboard.press("Space");
    await page.keyboard.press("Escape");
    await source(page, action).press("Enter");
    await expect(
      page.locator(`.message-row[data-note-id="${action.id}"]`),
    ).toBeFocused();
    await page.goBack();
    await expect(source(page, action)).toBeFocused();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath("dashboard-200-percent.png"),
      animations: "disabled",
    });
  } finally {
    await context.close();
  }
});
