import { expect, test, type Locator, type Page } from "@playwright/test";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const prototype = pathToFileURL(
  resolve("branding/threadstr/task-status/index.html"),
).href;
const filter = (page: Page) => page.locator('[data-placement="filter"]');
const status = (page: Page, id: string) =>
  page.locator("#tags-" + id + " > .task-status-zone");
const option = (zone: Locator, value: string) =>
  zone.locator('[data-value="' + value + '"]');
const rows = (page: Page) => page.locator("#message-list .message-row");
const dimensions = (node: Locator) =>
  node.evaluate((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return { x, y, width, height };
  });
async function enter(zone: Locator) {
  const box = await dimensions(zone);
  await zone.page().mouse.move(box.x + 6, box.y + box.height / 2);
  await expect(zone).toHaveAttribute("data-open", "true");
}

test.beforeEach(async ({ page }) => {
  await page.goto(prototype);
});

test("resting and expanded status use the metrics of an adjacent ordinary label", async ({
  page,
}) => {
  const zone = status(page, "lift");
  const ordinary = page.locator("#tags-lift > .message-label").first();
  const bubble = page.locator("#note-lift .message-bubble");
  const sibling = await dimensions(ordinary);
  const compact = await dimensions(zone.locator(".task-status-summary"));
  expect(sibling.height).toBe(18);
  expect(compact.height).toBe(sibling.height);
  expect(compact.y).toBe(sibling.y);
  expect(compact.x).toBeLessThan(sibling.x);
  expect(
    (await dimensions(zone.locator(".task-status-summary svg"))).height,
  ).toBe(14);
  const before = await dimensions(bubble);
  await enter(zone);
  await expect(zone.locator(".task-status-option")).toHaveText([
    "To do",
    "In progress",
    "Done",
  ]);
  expect((await dimensions(zone.locator(".task-status-options"))).height).toBe(
    sibling.height,
  );
  const textSize = (node: Locator) =>
    node.evaluate((el) => getComputedStyle(el).fontSize);
  expect(await textSize(option(zone, "progress"))).toBe(
    await textSize(ordinary),
  );
  await option(zone, "done").click();
  expect((await dimensions(bubble)).height).toBe(before.height);
  await page.mouse.move(12, 12);
  await expect(zone.locator(".task-status-summary")).toHaveAccessibleName(
    "Change task status, Done",
  );
  await expect(page.locator("#tags-lift > .message-label")).toHaveText([
    "Vendor",
    "Access",
  ]);
});

test("Tasks takes the rail row geometry and exposes only the three real states to the right", async ({
  page,
}) => {
  const zone = filter(page);
  const anchor = page.locator("#filter-Tasks");
  const all = await dimensions(page.locator("#filter-All"));
  const files = await dimensions(page.locator("#filter-Files"));
  const tasks = await dimensions(anchor);
  expect(tasks.x).toBe(files.x);
  expect(tasks.width).toBe(files.width);
  expect(tasks.height).toBe(files.height);
  expect(tasks.y).toBeGreaterThan(all.y);
  expect(tasks.y).toBeLessThan(files.y);
  const original = await rows(page).count();
  await enter(zone);
  expect((await dimensions(option(zone, "todo"))).x).toBeGreaterThanOrEqual(
    tasks.x + tasks.width,
  );
  await expect(zone.locator(".task-status-option")).toHaveText([
    "To do",
    "In progress",
    "Done",
  ]);
  await expect(rows(page)).toHaveCount(original);
  expect((await dimensions(zone.locator(".task-status-options"))).height).toBe(
    tasks.height,
  );
  await anchor.click();
  await expect(rows(page)).toHaveCount(3);
  await expect(anchor).toHaveAttribute("aria-pressed", "true");
});

test("modifier-click unions task statuses, intersects ordinary filters, and toggles the last state off", async ({
  page,
}) => {
  const modifier = await page.evaluate(() =>
    /Mac/.test(navigator.platform) ? "Meta" : "Control",
  );
  const zone = filter(page);
  await enter(zone);
  await option(zone, "todo").click();
  await expect(rows(page)).toHaveCount(1);
  await option(zone, "progress").click({ modifiers: [modifier] });
  await expect(rows(page)).toHaveCount(2);
  await expect(page.locator("#note-keys")).toBeVisible();
  await expect(page.locator("#note-lift")).toBeVisible();
  await expect(zone.locator('[aria-pressed="true"][data-value]')).toHaveCount(
    2,
  );
  await page.locator("#filter-Vendor").click({ modifiers: [modifier] });
  await expect(rows(page)).toHaveCount(1);
  await expect(page.locator("#note-lift")).toBeVisible();
  await enter(zone);
  await option(zone, "progress").click({ modifiers: [modifier] });
  await expect(rows(page)).toHaveCount(0);
  await option(zone, "todo").click({ modifiers: [modifier] });
  await expect(rows(page)).toHaveCount(1);
  await expect(page.locator("#filter-Vendor")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(zone.locator('[aria-pressed="true"][data-value]')).toHaveCount(
    0,
  );
  await option(zone, "done").click();
  await expect(rows(page)).toHaveCount(1);
  await expect(page.locator("#note-map")).toBeVisible();
  await expect(page.locator("#filter-Vendor")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await page.locator("#filter-All").click();
  await expect(rows(page)).toHaveCount(5);
});

test("keyboard toggles filters with a modifier and each message still has exactly one status", async ({
  page,
}) => {
  const modifier = await page.evaluate(() =>
    /Mac/.test(navigator.platform) ? "Meta" : "Control",
  );
  const zone = filter(page);
  await page.keyboard.press("Tab");
  await zone.locator(".task-status-summary").focus();
  await expect(zone.locator(".task-status-summary")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(option(zone, "todo")).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  await expect(option(zone, "progress")).toBeFocused();
  await page.keyboard.press(modifier + "+Enter");
  await expect(zone.locator('[data-value][aria-pressed="true"]')).toHaveCount(
    2,
  );
  await expect(rows(page)).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(zone.locator(".task-status-summary")).toBeFocused();
  const note = status(page, "lift");
  await note.locator(".task-status-summary").focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press(modifier + "+Enter");
  await expect(note.locator('[data-value][aria-pressed="true"]')).toHaveCount(
    1,
  );
  await expect(option(note, "todo")).toHaveAttribute("aria-pressed", "true");
});

test("keyboard combines native rail rows with previously selected statuses", async ({
  page,
}) => {
  const mod = await page.evaluate(() =>
    /Mac/.test(navigator.platform) ? "Meta" : "Control",
  );
  const zone = filter(page);
  await enter(zone);
  await option(zone, "todo").click();
  await option(zone, "progress").click({ modifiers: [mod] });
  const vendor = page.locator("#filter-Vendor");
  await vendor.focus();
  await vendor.press(mod + "+Enter");
  await expect(vendor).toHaveAttribute("aria-pressed", "true");
  await expect(zone.locator('[data-value][aria-pressed="true"]')).toHaveCount(
    2,
  );
  await expect(rows(page)).toHaveCount(1);
  await expect(vendor).toBeFocused();
  await vendor.press(mod + "+Space");
  await expect(vendor).toHaveAttribute("aria-pressed", "false");
  await expect(rows(page)).toHaveCount(2);
});

test("changing the last matching message returns keyboard focus to Tasks", async ({
  page,
}) => {
  const zone = filter(page);
  await enter(zone);
  await option(zone, "progress").click();
  await page.mouse.move(12, 12);
  await page.keyboard.press("Tab");
  const note = status(page, "lift");
  await note.locator(".task-status-summary").focus();
  await expect(option(note, "progress")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(rows(page)).toHaveCount(0);
  await expect(zone.locator(".task-status-summary")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(zone.locator(".task-status-summary")).toBeFocused();
  await page.locator("#filter-All").click();
  await expect(
    status(page, "lift").locator(".task-status-summary"),
  ).toHaveAccessibleName("Change task status, Done");
});

test("the cookbook demonstrates task filtering and label selection in its current theme", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto(
    pathToFileURL(resolve("branding/threadstr/ui/index.html")).href +
      "#task-status",
  );
  const specimen = page.getByTitle("Task status in a conversation");
  await expect(specimen).toBeVisible();
  const demo = specimen.contentFrame();
  const tasks = demo.getByRole("button", { name: "Tasks, 3", exact: true });
  await tasks.click();
  await expect(demo.locator(".message-row")).toHaveCount(3);
  const choices = demo.getByRole("toolbar", { name: "Filter tasks" });
  await choices.getByRole("button", { name: "To do" }).click();
  await choices.getByRole("button", { name: "In progress" }).click({
    modifiers: ["ControlOrMeta"],
  });
  await expect(demo.locator(".message-row")).toHaveCount(2);
  const historyLength = await page.evaluate(() => window.history.length);
  await page.getByRole("radio", { name: "Light", exact: true }).check();
  await expect(demo.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("radio", { name: "Neutral", exact: true }).check();
  await expect(demo.locator("html")).toHaveAttribute("data-theme", "neutral");
  expect(await page.evaluate(() => window.history.length)).toBe(historyLength);
  await expect(demo.locator(".message-row")).toHaveCount(2);
  const heading = demo.getByRole("heading", {
    name: /Riverside Move.*Move day/,
  });
  await expect(heading).toBeVisible();
  await expect(heading.getByRole("button")).toHaveCount(0);
  await demo.locator("#labels-lift").click();
  const picker = demo.getByRole("group", { name: "Label picker" });
  await picker.getByRole("button", { name: "Done", exact: true }).click();
  await expect(demo.locator(".message-row")).toHaveCount(1);
});
