import { expect, test } from "./fixtures.js";

test("unsupported attachments retain Show in Folder without enabling native Open", async ({
  page,
  request,
  localApp,
}) => {
  const created = await request.post(`${localApp.url}/api/chats`, {
    data: { title: "Attachment safety", accent: "ocean" },
  });
  const project = (await created.json()) as { id: string };
  await request.post(`${localApp.url}/api/chats/${project.id}/notes`, {
    multipart: {
      body: "Keep this file without launching its handler.",
      files: {
        name: "profile.terminal",
        mimeType: "text/plain",
        buffer: Buffer.from("inert test fixture"),
      },
    },
  });
  await page.goto(localApp.url);
  await page
    .getByRole("button", { name: "Open Attachment safety", exact: true })
    .click();
  const open = page.getByRole("button", {
    name: "Open profile.terminal",
    exact: true,
  });
  await expect(open).toBeDisabled();
  await expect(
    page.getByText("Opening is blocked for this file type."),
  ).toBeVisible();
  const reveal = page.getByRole("button", {
    name: "Show profile.terminal in Folder",
    exact: true,
  });
  await expect(reveal).toBeEnabled();
  const offset = localApp.nativeActionReceipts().length;
  await reveal.focus();
  await expect(reveal).toBeFocused();
  await reveal.press("Enter");
  await expect
    .poll(() =>
      localApp
        .nativeActionReceipts()
        .slice(offset)
        .map((receipt) => receipt.action),
    )
    .toEqual(["reveal"]);
  expect(
    await page
      .locator(".attachment-card")
      .evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true);
});

test("browser export uses explicit POST and a navigation cannot download data", async ({
  page,
  localApp,
}) => {
  await page.goto(localApp.url);
  const result = await page.evaluate(async () => {
    const response = await fetch("/api/database/export", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ selection: "all" }),
    });
    return {
      status: response.status,
      type: response.headers.get("content-type"),
      size: (await response.blob()).size,
    };
  });
  expect(result.status).toBe(200);
  expect(result.type).toContain("application/vnd.on-track.backup+sqlite");
  expect(result.size).toBeGreaterThan(0);
  const navigation = await page.goto(`${localApp.url}/api/database/export`);
  expect(navigation?.headers()["content-disposition"]).toBeUndefined();
  expect(navigation?.headers()["content-type"]).not.toContain("backup+sqlite");
});

test("offers a protected local file exception with Cancel focused for each open", async ({
  page,
  request,
  localApp,
  isMobile,
}, testInfo) => {
  const chat = await (
    await request.post(localApp.url + "/api/chats", {
      data: { title: "File review", accent: "moss" },
    })
  ).json();
  for (const name of ["review.json", "review.command"])
    await request.post(localApp.url + "/api/chats/" + chat.id + "/notes", {
      multipart: {
        files: { name, mimeType: "text/plain", buffer: Buffer.from("{}") },
      },
    });
  await page.goto(localApp.url);
  const project = page.getByRole("button", {
    name: "Open File review",
    exact: true,
  });
  await project.click();
  const open = page.getByRole("button", { name: "Open review.json" });
  const executable = page.getByRole("button", { name: "Open review.command" });
  await expect(open).toBeDisabled();
  await expect(open).toHaveAccessibleDescription(/Settings → General/);
  await expect(executable).not.toHaveAccessibleDescription(/Settings/);
  const settings = page.getByRole("button", { name: "Settings", exact: true });
  const restrict = page.getByRole("checkbox", {
    name: "Restrict opening by file type",
  });
  const back = page.getByRole("button", {
    name: "Back to projects",
    exact: true,
  });
  if (isMobile) await back.click();
  await settings.click();
  await expect(restrict).toBeEnabled();
  await expect(restrict).toBeChecked();
  await restrict.click();
  await expect(restrict).toBeEnabled();
  await expect(restrict).not.toBeChecked();
  await page.screenshot({ path: testInfo.outputPath("file-setting.png") });
  await back.click();
  if (isMobile) await project.click();
  await expect(open).toBeEnabled();
  await expect(executable).toBeDisabled();
  const offset = localApp.nativeActionReceipts().length;
  const dialog = page.getByRole("dialog", { name: "Open this file?" });
  // Native dialogs return focus to the previously focused element. A pointer
  // click alone does not focus a button on WebKit.
  await open.focus();
  await open.press("Enter");
  await expect(dialog).toContainText("review.json");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
  await open.click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(localApp.nativeActionReceipts()).toHaveLength(offset);
  await open.click();
  await dialog.getByRole("button", { name: "Open anyway" }).click();
  await expect
    .poll(() => localApp.nativeActionReceipts().length)
    .toBe(offset + 1);
  await open.click();
  await expect(dialog).toBeVisible();
  const other = await page.context().newPage();
  await other.goto(localApp.url);
  await other.getByRole("button", { name: "Settings", exact: true }).click();
  const otherRestriction = other.getByRole("checkbox", {
    name: "Restrict opening by file type",
  });
  await expect(otherRestriction).toBeEnabled();
  await expect(otherRestriction).not.toBeChecked();
  await otherRestriction.click();
  await expect(otherRestriction).toBeChecked();
  await other.close();
  await page.bringToFront();
  await expect(
    page.locator('button[aria-label="Open review.json"]'),
  ).toBeDisabled();
  await dialog.getByRole("button", { name: "Open anyway" }).click();
  await expect(open).toBeDisabled();
  await expect(page.getByRole("alert")).toContainText("permission changed");
  expect(localApp.nativeActionReceipts()).toHaveLength(offset + 1);
});
