import { chooseTimestamp } from "./timestamp.js";
import { expect, test } from "./fixtures.js";

test("reopens an unsent message and its files after restart, then sends it once", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  const title = "Unfinished handover";
  const chat = await (
    await request.post(`${localApp.url}/api/chats`, {
      data: { title, accent: "moss" },
    })
  ).json();
  await page.goto(localApp.url);
  const open = page.getByRole("button", { name: `Open ${title}`, exact: true });
  await open.click();
  const composer = page.getByLabel("Add a note", { exact: true });
  const body = "  First line\nA second line  ";
  await composer.fill(body);
  await page.getByRole("button", { name: /Show sender options/ }).click();
  await page.getByLabel("Sender name").fill("Maya");
  await page.getByRole("button", { name: "Choose timestamp" }).click();
  await chooseTimestamp(page, "2026-11-18T09:15");
  await page.getByLabel("Attach files").setInputFiles([
    {
      name: "agenda.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("First attachment"),
    },
    {
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Second attachment"),
    },
  ]);
  await expect(page.getByText("Draft saved", { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("draft-saved.png") });
  await localApp.restart();
  await page.reload();
  await open.click();
  await expect(composer).toHaveValue(body);
  await expect(page.getByLabel("Sender name")).toHaveValue("Maya");
  await expect(
    page.getByRole("button", {
      name: /Change timestamp, November 18, 2026.*09:15/,
    }),
  ).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".pending-attachment strong")).toHaveText([
    "agenda.txt",
    "notes.txt",
  ]);
  await expect(page.locator(".history [data-note-id]")).toHaveCount(0);
  await page.getByRole("button", { name: "Add note", exact: true }).click();
  await expect(composer).toHaveValue("");
  const row = page.locator(".history [data-note-id]");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("First line");
  await expect(row).toContainText("agenda.txt");
  await expect(row).toContainText("notes.txt");
  const detail = await (
    await request.get(`${localApp.url}/api/chats/${chat.id}`)
  ).json();
  expect(detail.notes[0].sender).toBe("Maya");
  expect(
    detail.notes[0].attachments.map(
      (file: { filename: string }) => file.filename,
    ),
  ).toEqual(["agenda.txt", "notes.txt"]);
  await page.reload();
  await open.click();
  await expect(composer).toHaveValue("");
  await expect(page.locator(".pending-attachment")).toHaveCount(0);
});

test("keeps a file added in another window while an older edit is open", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop-chromium",
    "Desktop edit conflict",
  );
  const chats = localApp.url + "/api/chats";
  const project = await request.post(chats, {
    data: { title: "Proof review", accent: "ocean" },
  });
  const notes = chats + "/" + (await project.json()).id + "/notes";
  const note = await (
    await request.post(notes, { multipart: { body: "First proof" } })
  ).json();
  await page.goto(localApp.url);
  await page
    .getByRole("button", { name: "Open Proof review", exact: true })
    .click();
  const row = page.locator(".message-row").filter({ hasText: "First proof" });
  await row.hover();
  await row.getByRole("button", { name: "More message actions" }).click();
  await row.getByRole("menuitem", { name: "Edit message" }).click();
  const editor = page.getByRole("textbox", { name: "Edit message" });
  await editor.fill("My unsaved changes");
  const concurrent = await request.patch(notes + "/" + note.id, {
    multipart: {
      body: note.body,
      files: {
        name: "proof.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("new"),
      },
    },
  });
  expect(concurrent.ok()).toBe(true);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByText(/This message changed in another window/),
  ).toBeVisible();
  await expect(editor).toHaveValue("My unsaved changes");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(row).toContainText("proof.txt");
  await page.reload();
  await page
    .getByRole("button", { name: "Open Proof review", exact: true })
    .click();
  await expect(row).toContainText("proof.txt");
});
