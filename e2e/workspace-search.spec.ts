import { expect, test } from "./fixtures.js";

test("searches all projects and applies an inclusive range to both panes", async ({
  page,
  request,
  localApp,
  isMobile,
}, testInfo) => {
  const api = localApp.url + "/api/chats";
  const now = new Date(),
    year = now.getFullYear(),
    month = now.getMonth();
  const date = (day: number) => new Date(year, month, day);
  const full = (day: number) =>
    date(day).toLocaleDateString("en-US", { dateStyle: "long" });
  const chat = async (title: string, endpoint = api) =>
    (
      await request.post(endpoint, {
        data: endpoint === api ? { title, accent: "iris" } : { title },
      })
    ).json();
  const main = await chat("Amsterdam");
  const root = await chat("Travel notes");
  const child = await chat("Reservations", api + "/" + root.id + "/subthreads");
  const outside = await chat("Design review");
  await request.put(api + "/" + main.id + "/pin");
  const note = async (id: string, body: string, at: number) => {
    const result = await request.post(api + "/" + id + "/notes", {
      multipart: { body, createdAt: String(at) },
    });
    expect(result.ok(), await result.text()).toBeTruthy();
    return result.json();
  };
  await note(main.id, "Rail tickets", +date(6));
  await note(main.id, "Vermeer exhibition passes", +date(7));
  await note(main.id, "Canal walk", +date(12) - 1);
  await note(child.id, "Vermeer booking reference", +date(10));
  await note(outside.id, "Vermeer brochure", +date(12));
  await page.goto(localApp.url);
  const buttons = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const field = page.getByRole("searchbox", { name: "Search all projects" });
  await buttons("Open Amsterdam").click();
  await expect(page.locator(".message-row")).toHaveCount(3);
  if (isMobile) await buttons("Back to projects").click();
  await expect(field).toHaveAttribute("placeholder", "Search all projects");
  expect((await field.boundingBox())!.height).toBe(34);
  await buttons("Filter by date").click();
  await buttons(full(7)).click();
  await expect(buttons("Apply")).toBeDisabled();
  await page.keyboard.press("ArrowRight");
  await expect(buttons(full(8))).toBeFocused();
  await buttons(full(11)).click();
  await expect(buttons("Apply")).toBeEnabled();
  await expect(buttons("Apply")).toHaveCSS(
    "background-color",
    "rgb(41, 90, 203)",
  );
  await page.screenshot({ path: testInfo.outputPath("calendar.png") });
  await buttons("Apply").click();
  const chip = page.getByRole("group", { name: "Active date filter" });
  await expect(chip).toContainText("7–11");
  expect((await chip.boundingBox())!.height).toBeLessThanOrEqual(34);
  await expect(buttons("Open Design review")).toHaveCount(0);
  await expect(buttons("Open Travel notes")).toHaveCount(0);
  await expect(buttons("Open Reservations")).toBeVisible();
  await expect(page.locator("#rail-items-Pinned")).toContainText("Amsterdam");
  if (isMobile) await buttons("Open Amsterdam").click();
  await expect(page.locator(".message-row")).toHaveCount(2);
  await expect(buttons("All 2")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("filtered.png") });
  await buttons("Search messages").click();
  const local = page.getByRole("searchbox", { name: "Search messages" });
  await local.fill("Rail tickets");
  await expect(page.getByText("No matching messages")).toBeVisible();
  await page.getByRole("checkbox", { name: "Project", exact: true }).check();
  await expect(page.getByText("No matching messages")).toBeVisible();
  await local.press("Escape");
  if (isMobile) await buttons("Back to projects").click();
  await field.fill("vermeer");
  await expect(page.locator(".message-hit")).toHaveCount(2);
  await page
    .locator(".message-hit")
    .filter({ hasText: "Reservations" })
    .click();
  await expect(page.locator(".message-row")).toHaveCount(1);
  await expect(page.locator(".message-row")).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath("combined.png") });
  if (isMobile) await buttons("Back to projects").click();
  else await page.mouse.move(500, 40);
  for (const value of ["neutral", "dark", "light"]) {
    await page.evaluate((theme) => {
      document.documentElement.dataset.theme = theme;
    }, value);
    await expect(chip).toBeInViewport();
    const selected = page.locator(".message-hit[aria-current=true]");
    if (isMobile) {
      // Back closes the active conversation and restores the matching list.
      await expect(selected).toHaveCount(0);
      await expect(page.locator(".message-hit")).toHaveCount(2);
      continue;
    }
    await expect(selected).toBeVisible();
    expect(
      await chip.evaluate((el) => getComputedStyle(el).backgroundColor),
    ).toBe(
      await selected.evaluate((el) => getComputedStyle(el).backgroundColor),
    );
  }
  await chip.locator(".change-range").click();
  await buttons(full(6)).click();
  await page.keyboard.press("Escape");
  await expect(chip).toContainText("7–11");
  await buttons("Clear date filter").click();
  await expect(field).toHaveValue("vermeer");
  await expect(page.locator(".message-hit")).toHaveCount(3);
  await buttons("Clear global search").click();
  await expect(field).toBeFocused();
  await expect(buttons("Open Design review")).toBeVisible();
});

test("keeps later pages reachable after opening an older result and sending a message", async ({
  page,
  request,
  localApp,
  isMobile,
}) => {
  const endpoint = localApp.url + "/api/chats";
  const chat = await (
    await request.post(endpoint, {
      data: { title: "Studio journal", accent: "moss" },
    })
  ).json();
  const created = Date.now() - 100000;
  for (let i = 0; i < 116; i++) {
    const result = await request.post(endpoint + "/" + chat.id + "/notes", {
      multipart: {
        body: i === 0 ? "Needlepoint samples" : "Studio entry " + i,
        createdAt: String(created + i),
      },
    });
    expect(result.ok()).toBeTruthy();
  }
  const fullReads: string[] = [];
  page.on("request", (req) => {
    if (req.method() === "GET" && req.url() === endpoint + "/" + chat.id)
      fullReads.push(req.url());
  });
  await page.goto(localApp.url);
  const search = page.getByRole("searchbox", { name: "Search all projects" });
  await search.fill("needlepoint");
  await expect(page.locator(".message-hit")).toHaveCount(1);
  await search.press("Enter");
  await expect(page.locator(".message-row").first()).toBeFocused();
  const later = page.getByRole("button", { name: "Load later messages" });
  await expect(later).toBeVisible();
  const draft = page.getByLabel("Add a note", { exact: true });
  await draft.fill("Just saved");
  await draft.press("Control+Enter");
  await expect(
    page.locator(".message-body").getByText("Just saved"),
  ).toBeVisible();
  await later.click();
  await expect(page.locator(".message-row")).toHaveCount(117);
  await expect(later).toHaveCount(0);
  expect(fullReads).toHaveLength(0);
  if (isMobile)
    await page
      .getByRole("button", { name: "Back to projects", exact: true })
      .click();
  await search.fill("Studio entry");
  await expect(page.locator(".message-hit")).toHaveCount(20);
  await page.getByRole("button", { name: "Show more", exact: true }).click();
  await expect(page.locator(".message-hit")).toHaveCount(40);
});

test("edits one date, handles an empty range, and restores keyboard focus at desktop zoom", async ({
  page,
  localApp,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce", forcedColors: "active" });
  await page.goto(localApp.url);
  await page.evaluate(() => {
    document.documentElement.style.zoom = "2";
  });
  const filter = page.getByRole("button", {
    name: "Filter by date",
    exact: true,
  });
  await filter.click();
  const dialog = page.getByRole("dialog", { name: "Filter by message date" });
  const day = dialog.locator("[data-day][tabindex='0']");
  await page.keyboard.press("Shift+PageDown");
  await day.press("Enter");
  await day.press("Enter");
  const apply = dialog.getByRole("button", { name: "Apply" });
  await expect(apply).toBeEnabled();
  await apply.click();
  const edit = page.getByRole("button", { name: /Change date filter/ });
  await expect(edit).toBeFocused();
  await expect(page.getByText("No chats in this range")).toBeVisible();
  await edit.click();
  await dialog.getByRole("button", { name: /^From/ }).click();
  await page.keyboard.press("ArrowLeft");
  await day.press("Enter");
  await apply.click();
  await expect(edit).toContainText("–");
  await page.getByRole("button", { name: "Clear date filter" }).click();
  await expect(filter).toBeFocused();
});
