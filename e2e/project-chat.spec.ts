import { chooseTimestamp } from "./timestamp.js";
import type { APIRequestContext } from "@playwright/test";
import { readFileSync, realpathSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import Database from "better-sqlite3";

import { expect, test } from "./fixtures.js";

type Box = {
  top: number;
  bottom: number;
  height: number;
  left: number;
  right: number;
  width: number;
};

type ScrollMetrics = {
  clientHeight: number;
  scrollHeight: number;
  top: number;
  bottom: number;
};

type AttachmentRow = {
  chatId: string;
  id: string;
  noteId: string;
  storagePath: string;
  byteSize: number;
  modifiedAt: number;
};

test("navigates history boundaries and paints accepted sends without changing shortcuts", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  const chat = await createProject(request, localApp.url, {
    title: "Navigation and send",
    accent: "coral",
  });
  for (let i = 0; i < 20; i++)
    await addNote(
      request,
      localApp.url,
      chat.id,
      `History message ${i}\nA concrete decision worth keeping.`,
      Date.now() - 100000 + i,
    );
  await page.goto(localApp.url);
  await page.getByRole("button", { name: "Open Navigation and send" }).click();
  const history = page.locator(".history");
  await expect(
    page.getByRole("button", { name: "Scroll to beginning" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Scroll to beginning" }).click();
  await expect
    .poll(() => history.evaluate((el) => el.scrollTop))
    .toBeLessThan(25);
  await expect(
    page.getByRole("button", { name: "Scroll to beginning" }),
  ).toHaveCount(0);
  const down = page.getByRole("button", { name: "Scroll to end" });
  await down.focus();
  await down.press("Enter");
  await expect
    .poll(() =>
      history.evaluate(
        (el) => el.scrollHeight - el.clientHeight - el.scrollTop,
      ),
    )
    .toBeLessThan(25);
  await expect(history).toBeFocused();
  const textarea = page.getByLabel("Add a note");
  await textarea.fill("A new note");
  await textarea.press("Enter");
  await expect(textarea).toHaveValue("A new note\n");
  await page.evaluate(() => {
    const events: string[] = [];
    (window as unknown as { sendAnimations: string[] }).sendAnimations = events;
    document.addEventListener("animationstart", (event) =>
      events.push((event as AnimationEvent).animationName),
    );
  });
  await textarea.press("Control+Enter");
  await expect(textarea).toHaveValue("");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { sendAnimations: string[] }).sendAnimations,
      ),
    )
    .toEqual(expect.arrayContaining(["composer-send-glow", "message-arrive"]));
  // Hold the real keyframe at its peak for theme/viewport visual review.
  for (const theme of ["light", "neutral", "dark"]) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await textarea.fill(`A thought captured in ${theme}`);
    await page.getByRole("button", { name: /Add note/ }).click();
    await expect(textarea).toHaveValue("");
    await page.locator(".composer").evaluate((element) => {
      for (const animation of element.getAnimations()) {
        animation.pause();
        animation.currentTime = 130;
      }
    });
    await page.screenshot({
      path: testInfo.outputPath(`send-glow-${theme}.png`),
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
  const edited = page
    .locator(".history [data-note-id]")
    .filter({ hasText: "A thought captured in dark" });
  await edited.getByRole("button", { name: "More message actions" }).click();
  await edited
    .getByRole("menuitem", { name: "Edit message", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Edit message" })
    .fill("A revised thought");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(textarea).toHaveValue("");
  await expect(page.locator(".composer")).toHaveAttribute(
    "data-send-feedback",
    "",
  );
  expect(
    await page
      .locator(".composer")
      .evaluate((element) =>
        element
          .getAnimations()
          .some(
            (animation) =>
              animation instanceof CSSAnimation &&
              animation.animationName === "composer-send-glow",
          ),
      ),
  ).toBe(true);
  await expect(edited).toHaveCount(0);
  await expect(page.locator(".history .message-row--arriving")).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await textarea.fill("Reduced motion note");
  await page.getByRole("button", { name: /Add note/ }).click();
  await expect(textarea).toHaveValue("");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { sendAnimations: string[] }).sendAnimations,
      ),
    )
    .toContain("composer-send-static");
  await page.screenshot({
    path: testInfo.outputPath("history-navigation-send.png"),
  });
});

function viewportName(testName: string): string {
  return testName.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
}

async function createProject(
  request: APIRequestContext,
  url: string,
  input: { title: string; accent: string },
): Promise<{ id: string; title: string }> {
  const response = await request.post(`${url}/api/chats`, { data: input });
  expect(response.ok()).toBe(true);
  return (await response.json()) as { id: string; title: string };
}

async function addNote(
  request: APIRequestContext,
  url: string,
  chatId: string,
  body: string,
  createdAt?: number,
): Promise<{ id: string }> {
  const response = await request.post(`${url}/api/chats/${chatId}/notes`, {
    multipart: {
      body,
      ...(createdAt === undefined ? {} : { createdAt: String(createdAt) }),
    },
  });
  expect(response.ok()).toBe(true);
  return (await response.json()) as { id: string };
}

function readAttachmentRow(
  dataDirectory: string,
  projectTitle: string,
  filename: string,
): AttachmentRow {
  const database = new Database(join(dataDirectory, "on-track.sqlite"), {
    readonly: true,
    fileMustExist: true,
  });
  try {
    const row = database
      .prepare(
        `SELECT attachment.id,
                chat.id AS chatId,
                attachment.note_id AS noteId,
                attachment.storage_path AS storagePath,
                attachment.byte_size AS byteSize,
                attachment.modified_at AS modifiedAt
           FROM note_attachments attachment
           JOIN notes note ON note.id = attachment.note_id
           JOIN chats chat ON chat.id = note.chat_id
          WHERE chat.title = ? AND attachment.filename = ?
          ORDER BY attachment.rowid DESC
          LIMIT 1`,
      )
      .get(projectTitle, filename) as AttachmentRow | undefined;
    if (!row) throw new Error(`Attachment ${filename} was not persisted.`);
    return row;
  } finally {
    database.close();
  }
}

test("creates, customizes, records, and reopens a private project thread", async ({
  page,
  localApp,
}, testInfo) => {
  const unexpectedHosts = new Set<string>();
  page.on("request", (request) => {
    const host = new URL(request.url()).hostname;
    if (host !== "127.0.0.1" && host !== "localhost") unexpectedHosts.add(host);
  });

  const suffix = `${testInfo.project.name}-${Date.now()}`;
  const projectName = `Launch ${suffix}`;
  const renamedProject = `Delivery ${suffix}`;
  const note = "Decision\nShip the smallest useful workflow.";

  await page.goto(localApp.url);
  await page.getByRole("button", { name: "New project" }).click();
  await page.getByLabel("Project name").fill(projectName);
  const picker = page.getByRole("group", { name: "Accent", exact: true });
  await expect(picker.getByRole("radio")).toHaveCount(15);
  await expect(
    picker.getByRole("radio", { name: "Coral", exact: true }),
  ).toBeChecked();
  await picker.getByRole("radio", { name: "Ocean", exact: true }).check();
  await page.getByRole("button", { name: "Create project" }).click();

  await expect(page.getByRole("heading", { name: projectName })).toBeVisible();
  if (testInfo.project.name === "mobile-webkit") {
    await expect(
      page.getByRole("button", { name: "Back to projects" }),
    ).toBeFocused();
  }
  await page.getByLabel("Add a note").fill(note);
  await page.getByRole("button", { name: "Choose timestamp" }).click();
  const calendar = page.getByRole("dialog", { name: "Choose timestamp" });
  await expect(calendar).toBeInViewport({ ratio: 1 });
  const cells = await calendar
    .locator(".dates-pair > *")
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().height),
    );
  expect(cells[0]).toBe(cells[1]);
  await page.screenshot({
    path: testInfo.outputPath("composer-timestamp.png"),
  });
  await chooseTimestamp(page, "2026-08-30T10:15");
  await page.getByRole("button", { name: /Add note/ }).click();
  await expect(
    page
      .locator(".message-list")
      .getByText("Ship the smallest useful workflow."),
  ).toBeVisible();
  await expect(page.getByText("August 30, 2026")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Edit", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".message-bubble").first()).toBeVisible();

  const messageLayout = await page.evaluate(() => {
    const bubble = document.querySelector(".message-bubble")!;
    const actions = document.querySelector(".message-actions")!;
    const editButton = document.querySelector(".edit-project-button")!;
    const composer = document.querySelector(".composer")!;
    return {
      bubbleRight: bubble.getBoundingClientRect().right,
      bubbleLeft: bubble.getBoundingClientRect().left,
      actionsTop: actions.getBoundingClientRect().top,
      actionsRight: actions.getBoundingClientRect().right,
      bubbleBottom: bubble.getBoundingClientRect().bottom,
      editRight: editButton.getBoundingClientRect().right,
      composerRight: composer.getBoundingClientRect().right,
    };
  });
  if (testInfo.project.name === "mobile-webkit") {
    expect(messageLayout.actionsTop).toBeGreaterThanOrEqual(
      messageLayout.bubbleBottom,
    );
  } else {
    expect(messageLayout.actionsRight).toBeLessThanOrEqual(
      messageLayout.bubbleLeft,
    );
  }
  expect(messageLayout.bubbleRight).toBeCloseTo(messageLayout.composerRight, 0);
  expect(messageLayout.editRight).toBeCloseTo(messageLayout.composerRight, 0);

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Project name").fill(renamedProject);
  await expect(picker.getByRole("radio")).toHaveCount(15);
  await expect(
    picker.getByRole("radio", { name: "Ocean", exact: true }),
  ).toBeChecked();
  await picker.getByRole("radio", { name: "Orchid", exact: true }).check();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(
    page.getByRole("heading", { name: renamedProject }),
  ).toBeVisible();

  const previousPid = localApp.pid();
  await localApp.restart();
  expect(localApp.pid()).not.toBe(previousPid);
  await page.goto(localApp.url);
  const projectButton = page.getByRole("button", {
    name: `Open ${renamedProject}`,
  });
  await projectButton.click();
  if (testInfo.project.name === "mobile-webkit") {
    const backButton = page.getByRole("button", { name: "Back to projects" });
    await expect(backButton).toBeFocused();
    await backButton.click();
    await expect(projectButton).toBeFocused();
    await projectButton.click();
    await expect(backButton).toBeFocused();
  }
  await expect(
    page.getByRole("heading", { name: renamedProject }),
  ).toBeVisible();
  await expect(
    page
      .locator(".message-list")
      .getByText("Ship the smallest useful workflow."),
  ).toBeVisible();
  await expect(page.locator(".message-bubble").first()).toHaveCSS(
    "background-image",
    /linear-gradient\(.+oklch/,
  );
  await page.screenshot({
    path: testInfo.outputPath("workspace.png"),
    fullPage: true,
  });
  expect([...unexpectedHosts]).toEqual([]);
});

test("pins projects in a title-only rail with Attention status", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  const suffix = `${viewportName(testInfo.project.name)}-${Date.now()}`;
  const pinned = await createProject(request, localApp.url, {
    title: `Pinned ${suffix}`,
    accent: "coral",
  });
  const current = await createProject(request, localApp.url, {
    // An unpinned project may also contain a section name in its title.
    title: `Pinned discussion ${suffix}`,
    accent: "ocean",
  });
  const earlier = await createProject(request, localApp.url, {
    title: `Earlier alert ${suffix}`,
    accent: "moss",
  });
  await addNote(
    request,
    localApp.url,
    pinned.id,
    "A private project note that must never appear in the project rail.",
  );
  const currentNote = await addNote(
    request,
    localApp.url,
    current.id,
    "Needs attention today",
  );
  const earlierNote = await addNote(
    request,
    localApp.url,
    earlier.id,
    "Needed attention earlier",
    Date.now() - 86_400_000,
  );
  expect(
    (
      await request.put(
        `${localApp.url}/api/chats/${current.id}/notes/${currentNote.id}/labels/attention`,
      )
    ).ok(),
  ).toBe(true);
  expect(
    (
      await request.put(
        `${localApp.url}/api/chats/${earlier.id}/notes/${earlierNote.id}/labels/attention`,
      )
    ).ok(),
  ).toBe(true);
  expect(
    (await request.put(`${localApp.url}/api/chats/${pinned.id}/pin`)).ok(),
  ).toBe(true);

  await page.goto(localApp.url);
  const pinnedSection = page.getByRole("region", {
    name: "Pinned",
    exact: true,
  });
  await expect(pinnedSection).toContainText(pinned.title);
  const openPinned = page.getByRole("button", { name: `Open ${pinned.title}` });
  const pinnedControl = page.getByRole("button", {
    name: `Pin ${pinned.title}`,
  });
  await expect(pinnedControl).toBeHidden();
  if (testInfo.project.name === "mobile-webkit") {
    await page
      .getByRole("button", { name: `Shortcuts for ${pinned.title}` })
      .tap();
  } else {
    await openPinned.hover();
    await expect(pinnedControl).toBeVisible();
    await page.mouse.move(1, 1);
    await expect(pinnedControl).toBeHidden();
    await openPinned.focus();
  }
  await expect(pinnedControl).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: `Open ${current.title}` }).locator(".."),
  ).toHaveAttribute("data-attention-state", "today");
  await expect(
    page.getByRole("button", { name: `Open ${earlier.title}` }).locator(".."),
  ).toHaveAttribute("data-attention-state", "earlier");
  await expect(
    page.getByRole("button", { name: `Open ${pinned.title}` }),
  ).toHaveText(pinned.title);
  await expect(page.locator(".project-rail")).not.toContainText(
    "A private project note",
  );

  const currentPin = page.getByRole("button", {
    name: `Pin ${current.title}`,
  });
  const openCurrent = page.getByRole("button", {
    name: `Open ${current.title}`,
    exact: true,
  });
  if (testInfo.project.name === "mobile-webkit")
    await page
      .getByRole("button", { name: `Shortcuts for ${current.title}` })
      .tap();
  else await openCurrent.hover();
  const alert = page.getByRole("button", {
    name: `Alert ${current.title}`,
    exact: true,
  });
  await alert.click();
  await expect(alert).toHaveAttribute("aria-pressed", "true");
  await expect(openCurrent).toHaveAccessibleDescription(/Manual alert/);
  await currentPin.click();
  await expect(pinnedSection).toContainText(current.title);
  if (testInfo.project.name === "desktop-chromium") {
    await page.mouse.move(600, 10);
    await expect(currentPin).toBeHidden();
    await openCurrent.hover();
  } else await expect(currentPin).toBeFocused();
  await expect(currentPin).toHaveAttribute("aria-pressed", "true");
  await currentPin.click();
  await expect(
    page.getByRole("region", { name: "Projects", exact: true }),
  ).toContainText(current.title);
  if (testInfo.project.name === "desktop-chromium") await openCurrent.hover();
  await expect(currentPin).toHaveAttribute("aria-pressed", "false");

  await localApp.restart();
  await page.goto(localApp.url);
  await openPinned.focus();
  await expect(pinnedControl).toHaveAttribute("aria-pressed", "true");
  await openCurrent.focus();
  await expect(currentPin).toHaveAttribute("aria-pressed", "false");
  await expect(alert).toHaveAttribute("aria-pressed", "true");
  await alert.press("Escape");
  await expect(alert).toBeHidden();
  await expect(
    openCurrent
      .locator("..")
      .locator(".project-shortcuts-disclosure .attention-dot--today"),
  ).toBeVisible();
  await expect(page.locator(".project-dot, .project-arrow")).toHaveCount(0);

  await page.screenshot({
    path: testInfo.outputPath("project-sidebar.png"),
    fullPage: true,
  });
});

test("collapses long messages using the persisted project default", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  const suffix = `${viewportName(testInfo.project.name)}-${Date.now()}`;
  const project = await createProject(request, localApp.url, {
    title: `Long messages ${suffix}`,
    accent: "ocean-gradient",
  });
  const body = [
    "## Weekly research summary",
    "[Visible reference](https://example.com/visible)",
    ...Array.from(
      { length: 18 },
      (_, index) =>
        `Paragraph ${index + 1}: the project history remains compact until the reader asks for the full context.`,
    ),
    "[Clipped reference](https://example.com/clipped)",
  ].join("\n\n");
  await addNote(request, localApp.url, project.id, body);

  await page.goto(localApp.url);
  await page.getByRole("button", { name: `Open ${project.title}` }).click();
  const showMore = page.getByRole("button", { name: "Show more" });
  const viewport = page.locator(".message-body-viewport");
  const visibleLink = page.getByRole("link", { name: "Visible reference" });
  const clippedLink = page.getByRole("link", { name: "Clipped reference" });
  await expect(showMore).toHaveAttribute("aria-expanded", "false");
  await expect(viewport).toHaveClass(/message-body-viewport--collapsed/);
  await expect(page.locator(".message-row--own .message-bubble")).toHaveCSS(
    "background-image",
    /linear-gradient\(.+oklch/,
  );
  await expect(showMore).toHaveCSS("padding-left", "6px");
  await expect(showMore).toHaveCSS("border-radius", "999px");
  const toggleColor = await showMore.evaluate(
    (el) => getComputedStyle(el).color,
  );
  const checkToggleHover = async (toggle: typeof showMore) => {
    await toggle.hover();
    await expect(toggle).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(toggle).toHaveCSS("text-decoration-line", "underline");
    await expect(toggle).toHaveCSS("text-underline-offset", "2px");
    await expect(toggle).not.toHaveCSS("color", toggleColor);
  };
  await checkToggleHover(showMore);
  await expect(visibleLink).not.toHaveAttribute("tabindex", "-1");
  await expect(clippedLink).toHaveAttribute("tabindex", "-1");
  const collapsedHeight = await viewport.evaluate(
    (element) => element.getBoundingClientRect().height,
  );
  expect(collapsedHeight).toBeCloseTo(192, 0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("long-message-collapsed.png"),
    fullPage: true,
  });

  await visibleLink.focus();
  await page.keyboard.press("Tab");
  await expect(showMore).toBeFocused();
  await expect(showMore).toHaveCSS("outline-style", "solid");
  await showMore.click();
  const showLess = page.getByRole("button", { name: "Show less" });
  await expect(showLess).toHaveAttribute("aria-expanded", "true");
  await checkToggleHover(showLess);
  await expect(viewport).not.toHaveClass(/message-body-viewport--collapsed/);
  await expect(visibleLink).not.toHaveAttribute("tabindex", "-1");
  await expect(clippedLink).not.toHaveAttribute("tabindex", "-1");
  expect(
    await viewport.evaluate(
      (element) => element.getBoundingClientRect().height,
    ),
  ).toBeGreaterThan(collapsedHeight);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const collapseDefault = page.getByRole("checkbox", {
    name: "Collapse long messages by default",
  });
  await expect(collapseDefault).toBeChecked();
  await collapseDefault.uncheck();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("button", { name: "Show less" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );

  await localApp.restart();
  await page.goto(localApp.url);
  await page.getByRole("button", { name: `Open ${project.title}` }).click();
  await expect(page.getByRole("button", { name: "Show less" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await page.screenshot({
    path: testInfo.outputPath("long-message-expanded.png"),
    fullPage: true,
  });
});

test("keeps labels visible and attachments full width in wide messages", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  const suffix = `${viewportName(testInfo.project.name)}-${Date.now()}`;
  const project = await createProject(request, localApp.url, {
    title: `Wide message layout ${suffix}`,
    accent: "ocean",
  });
  const body =
    "**Lorem Ipsum** is simply dummy text of the printing and typesetting industry. Lorem Ipsum has been the industry's standard dummy text ever since 1966, when designers at Letraset and James Mosley, the librarian at St Bride Printing Library in London, took a 1914 Cicero translation and scrambled it to make dummy text for Letraset's Body Type sheets. It has survived not only many decades, but also the leap into electronic typesetting, remaining essentially unchanged. It was popularised thanks to these sheets and more recently with desktop publishing software like Aldus PageMaker and Microsoft Word including versions of Lorem Ipsum.";

  await page.goto(localApp.url);
  await page.getByRole("button", { name: `Open ${project.title}` }).click();
  await page.getByLabel("Attach files").setInputFiles([
    {
      name: "research-notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("research notes"),
    },
    {
      name: "source-summary.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("source summary"),
    },
  ]);
  await page.getByLabel("Add a note").fill(body);
  await page.getByRole("button", { name: /Add note/ }).click();

  const message = page.locator(".message-row").last();
  await expect(message.locator(".attachment-card")).toHaveCount(2);
  const changeLabels = message.getByRole("button", { name: "Change labels" });
  if (testInfo.project.name === "mobile-webkit") {
    await changeLabels.tap();
  } else {
    await message.hover();
    await changeLabels.click();
  }
  const popover = message.locator(".message-label-popover");
  await expect(popover).toBeVisible();
  await popover.getByRole("checkbox", { name: "Pin" }).scrollIntoViewIfNeeded();

  const readGeometry = () =>
    message.evaluate((element) => {
      const history = element.closest(".history")!;
      const bubble = element.querySelector<HTMLElement>(".message-bubble")!;
      const attachment =
        element.querySelector<HTMLElement>(".attachment-list")!;
      const labelPopover = element.querySelector<HTMLElement>(
        ".message-label-popover",
      )!;
      const bubbleStyle = getComputedStyle(bubble);
      const box = (target: Element) => {
        const rect = target.getBoundingClientRect();
        return {
          left: rect.left,
          right: rect.right,
          width: rect.width,
        };
      };
      return {
        history: box(history),
        bubble: box(bubble),
        attachment: box(attachment),
        popover: box(labelPopover),
        bubblePaddingLeft: Number.parseFloat(bubbleStyle.paddingLeft),
        bubblePaddingRight: Number.parseFloat(bubbleStyle.paddingRight),
        documentFits: document.documentElement.scrollWidth <= window.innerWidth,
      };
    });
  const geometry = await readGeometry();

  if (testInfo.project.name === "desktop-chromium") {
    expect(geometry.attachment.width).toBeGreaterThan(460);
  }
  expect
    .soft(geometry.popover.left)
    .toBeGreaterThanOrEqual(geometry.history.left - 1);
  expect(geometry.popover.right).toBeLessThanOrEqual(
    geometry.history.right + 1,
  );
  expect
    .soft(
      Math.abs(
        geometry.attachment.left -
          (geometry.bubble.left + geometry.bubblePaddingLeft),
      ),
    )
    .toBeLessThanOrEqual(2);
  expect
    .soft(
      Math.abs(
        geometry.attachment.right -
          (geometry.bubble.right - geometry.bubblePaddingRight),
      ),
    )
    .toBeLessThanOrEqual(2);
  expect(geometry.documentFits).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("wide-message-layout.png"),
    fullPage: true,
  });
  if (testInfo.project.name === "desktop-chromium") {
    await page.setViewportSize({ width: 1024, height: 768 });
    const intermediateGeometry = await readGeometry();
    expect(intermediateGeometry.popover.left).toBeGreaterThanOrEqual(
      intermediateGeometry.history.left - 1,
    );
    expect(intermediateGeometry.popover.right).toBeLessThanOrEqual(
      intermediateGeometry.history.right + 1,
    );
    expect(
      Math.abs(
        intermediateGeometry.attachment.left -
          (intermediateGeometry.bubble.left +
            intermediateGeometry.bubblePaddingLeft),
      ),
    ).toBeLessThanOrEqual(2);
    expect(
      Math.abs(
        intermediateGeometry.attachment.right -
          (intermediateGeometry.bubble.right -
            intermediateGeometry.bubblePaddingRight),
      ),
    ).toBeLessThanOrEqual(2);
    expect(intermediateGeometry.documentFits).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath("wide-message-layout-1024.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 800, height: 768 });
    await message
      .getByRole("checkbox", { name: "Milestone" })
      .scrollIntoViewIfNeeded();
    const narrowDesktopGeometry = await readGeometry();
    expect(narrowDesktopGeometry.popover.left).toBeGreaterThanOrEqual(
      narrowDesktopGeometry.history.left - 1,
    );
    expect(narrowDesktopGeometry.popover.right).toBeLessThanOrEqual(
      narrowDesktopGeometry.history.right + 1,
    );
    expect(
      Math.abs(
        narrowDesktopGeometry.attachment.left -
          (narrowDesktopGeometry.bubble.left +
            narrowDesktopGeometry.bubblePaddingLeft),
      ),
    ).toBeLessThanOrEqual(2);
    expect(
      Math.abs(
        narrowDesktopGeometry.attachment.right -
          (narrowDesktopGeometry.bubble.right -
            narrowDesktopGeometry.bubblePaddingRight),
      ),
    ).toBeLessThanOrEqual(2);
    expect(narrowDesktopGeometry.documentFits).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath("wide-message-layout-800.png"),
      fullPage: true,
    });
  } else {
    await page.setViewportSize({ width: 320, height: 700 });
    await message
      .getByRole("checkbox", { name: "Milestone" })
      .scrollIntoViewIfNeeded();
    const minimumWidthGeometry = await readGeometry();
    expect(minimumWidthGeometry.popover.left).toBeGreaterThanOrEqual(
      minimumWidthGeometry.history.left - 1,
    );
    expect(minimumWidthGeometry.popover.right).toBeLessThanOrEqual(
      minimumWidthGeometry.history.right + 1,
    );
    expect(
      Math.abs(
        minimumWidthGeometry.attachment.left -
          (minimumWidthGeometry.bubble.left +
            minimumWidthGeometry.bubblePaddingLeft),
      ),
    ).toBeLessThanOrEqual(2);
    expect(
      Math.abs(
        minimumWidthGeometry.attachment.right -
          (minimumWidthGeometry.bubble.right -
            minimumWidthGeometry.bubblePaddingRight),
      ),
    ).toBeLessThanOrEqual(2);
    expect(minimumWidthGeometry.documentFits).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath("wide-message-layout-320.png"),
      fullPage: true,
    });
  }

  const deleteResponse = await request.delete(
    `${localApp.url}/api/chats/${project.id}`,
  );
  expect(deleteResponse.ok()).toBe(true);
});

test("uses compact desktop chrome and an auto-growing composer", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium");

  const project = await createProject(request, localApp.url, {
    title: "Desktop visual density",
    accent: "ocean",
  });
  await addNote(request, localApp.url, project.id, "A representative note.");

  await page.goto(localApp.url);
  await page.getByRole("button", { name: `Open ${project.title}` }).click();
  await expect(page.locator(".composer-wrap")).toBeVisible();

  const geometry = await page.evaluate(() => {
    const box = (selector: string): Box => {
      const rect = document.querySelector(selector)!.getBoundingClientRect();
      return {
        top: rect.top,
        bottom: rect.bottom,
        height: rect.height,
        left: rect.left,
        right: rect.right,
        width: rect.width,
      };
    };
    return {
      header: box(".chat-header"),
      filters: box(".history-filter"),
      history: box(".history"),
      composer: box(".composer-wrap"),
    };
  });

  expect(geometry.header.height).toBeLessThanOrEqual(64);
  expect(geometry.composer.height).toBeLessThanOrEqual(116);
  expect(geometry.history.height).toBeGreaterThanOrEqual(628);
  expect(geometry.filters.top).toBeCloseTo(geometry.history.top, 0);
  expect(geometry.filters.bottom).toBeCloseTo(geometry.composer.bottom, 0);
  expect(geometry.filters.right).toBeLessThanOrEqual(geometry.history.left + 1);

  const composer = page.getByLabel("Add a note");
  await composer.fill("One line");
  const oneLineHeight = await composer.evaluate(
    (element) => element.getBoundingClientRect().height,
  );
  await composer.fill("One\nTwo\nThree\nFour\nFive");
  const multilineHeight = await composer.evaluate(
    (element) => element.getBoundingClientRect().height,
  );
  expect(multilineHeight).toBeGreaterThan(oneLineHeight);

  await composer.fill("One\nTwo\nThree\nFour\nFive\nSix\nSeven\nEight");
  await expect(composer).toHaveCSS("overflow-y", "hidden");
  await composer.fill("One\nTwo\nThree\nFour\nFive\nSix\nSeven\nEight\nNine");
  await expect(composer).toHaveCSS("overflow-y", "auto");
  const cappedHeight = await composer.evaluate(
    (element) => element.getBoundingClientRect().height,
  );
  expect(cappedHeight).toBe(216);
  const expand = page.getByRole("button", { name: "Expand composer" });
  await expand.click();
  await expect(composer).toBeFocused();
  await expect(composer).toHaveCSS("height", "312px");
  await expect(composer).toHaveCSS("overflow-y", "hidden");
  await composer.fill(
    Array.from({ length: 13 }, (_, i) => String(i)).join("\n"),
  );
  await expect(composer).toHaveCSS("overflow-y", "auto");
  await page.getByRole("button", { name: "Collapse composer" }).click();
  await expect(composer).toHaveCSS("height", "216px");
  await expect(composer).toHaveValue(/11\n12$/);

  await composer.fill("");
  const clearedHeight = await composer.evaluate(
    (element) => element.getBoundingClientRect().height,
  );
  expect(clearedHeight).toBeCloseTo(oneLineHeight, 0);

  await page.setViewportSize({ width: 1920, height: 900 });
  const wideAlignment = await page.evaluate(() => {
    const right = (selector: string) =>
      document.querySelector(selector)!.getBoundingClientRect().right;
    return {
      bubble: right(".message-bubble"),
      edit: right(".edit-project-button"),
      composer: right(".composer"),
    };
  });
  expect(wideAlignment.bubble).toBeCloseTo(wideAlignment.composer, 0);
  expect(wideAlignment.edit).toBeCloseTo(wideAlignment.composer, 0);

  await composer.fill(
    "This note remains on one line in a wide workspace but should wrap after the desktop window becomes narrower.",
  );
  const wideComposerHeight = await composer.evaluate(
    (element) => element.getBoundingClientRect().height,
  );
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect
    .poll(() =>
      composer.evaluate((element) => element.getBoundingClientRect().height),
    )
    .toBeGreaterThan(wideComposerHeight);
});

test("attributes participant messages with the compact desktop sender control", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium");

  const project = await createProject(request, localApp.url, {
    title: "Participant attribution",
    accent: "ocean",
  });
  await page.goto(localApp.url);
  await page.getByRole("button", { name: `Open ${project.title}` }).click();

  const senderToggle = page.getByRole("button", {
    name: "Show sender options. Current sender: You",
  });
  await senderToggle.click();
  const senderRow = page.getByRole("group", { name: "Message sender" });
  const senderInput = senderRow.getByRole("textbox", { name: "Sender name" });
  const senderGeometry = await page.evaluate(() => ({
    trigger: document
      .querySelector<HTMLButtonElement>(
        '.composer-icon-button[aria-label="Hide sender options. Current sender: You"]',
      )!
      .getBoundingClientRect().height,
    row: document
      .querySelector<HTMLElement>(".composer-sender-row")!
      .getBoundingClientRect().height,
  }));
  expect(senderGeometry.trigger).toBeLessThanOrEqual(36);
  expect(senderGeometry.row).toBeLessThanOrEqual(46);

  await senderInput.fill("Maya Chen");
  await page.getByLabel("Add a note").fill("Maya's first update");
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(senderInput).toHaveValue("Maya Chen");
  await page.getByLabel("Add a note").fill("Maya's second update");
  await page.getByRole("button", { name: "Add note" }).click();

  await senderInput.fill("Omar Haddad");
  await page.getByLabel("Add a note").fill("Omar's update");
  await page.getByRole("button", { name: "Add note" }).click();

  const participantRows = page.locator(".message-row--participant");
  await expect(participantRows).toHaveCount(3);
  await expect(participantRows.first().locator(".message-bubble")).toHaveCSS(
    "background-image",
    "none",
  );
  const participantPresentation = await page.evaluate(() => {
    const rows = [
      ...document.querySelectorAll<HTMLElement>(".message-row--participant"),
    ];
    return rows.map((row) => {
      const bubble = row.querySelector<HTMLElement>(".message-bubble")!;
      const sender = row.querySelector<HTMLElement>(".message-sender")!;
      const actions = row.querySelector<HTMLElement>(".message-actions")!;
      return {
        bubbleRight: bubble.getBoundingClientRect().right,
        actionLeft: actions.getBoundingClientRect().left,
        bubbleColor: getComputedStyle(bubble).backgroundColor,
        senderColor: getComputedStyle(sender).color,
      };
    });
  });
  expect(participantPresentation[0]!.actionLeft).toBeGreaterThanOrEqual(
    participantPresentation[0]!.bubbleRight,
  );
  expect(
    new Set(participantPresentation.map((item) => item.bubbleColor)),
  ).toEqual(new Set([participantPresentation[0]!.bubbleColor]));
  expect(participantPresentation[0]!.senderColor).toBe(
    participantPresentation[1]!.senderColor,
  );
  expect(participantPresentation[0]!.senderColor).not.toBe(
    participantPresentation[2]!.senderColor,
  );
  await page.screenshot({
    path: testInfo.outputPath("participant-attribution.png"),
    fullPage: true,
  });

  const firstMaya = participantRows.filter({ hasText: "Maya's first update" });
  await firstMaya.getByRole("button", { name: "Change labels" }).click();
  await firstMaya
    .getByRole("toolbar", { name: "Task status" })
    .getByRole("button", { name: "To do", exact: true })
    .click();
  await page.getByRole("button", { name: "Tasks, 1", exact: true }).hover();
  await page
    .getByRole("toolbar", { name: "Filter tasks" })
    .getByRole("button", { name: "To do", exact: true })
    .click();
  await expect(firstMaya).toBeVisible();
  await expect(
    page.locator(".message-list").getByText("Omar's update"),
  ).toBeHidden();

  await firstMaya.getByRole("button", { name: "More message actions" }).click();
  await firstMaya.getByRole("menuitem", { name: "Edit message" }).click();
  await page.getByRole("button", { name: "You" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(
    page.locator(".message-row--own", { hasText: "Maya's first update" }),
  ).toBeVisible();
  await expect(page.locator(".message-avatar")).toHaveCount(0);

  await page.getByRole("button", { name: /^All / }).click();
  await page.setViewportSize({ width: 800, height: 720 });
  await senderInput.fill("M".repeat(80));
  await page.getByLabel("Add a note").fill("Long sender name");
  await page.getByRole("button", { name: "Add note" }).click();
  const longSenderRow = page.locator(".message-row--participant", {
    hasText: "Long sender name",
  });
  const longSenderGeometry = await longSenderRow.evaluate((row) => {
    const bubble = row.querySelector<HTMLElement>(".message-bubble")!;
    const sender = row.querySelector<HTMLElement>(".message-sender")!;
    const bubbleRect = bubble.getBoundingClientRect();
    const senderRect = sender.getBoundingClientRect();
    return {
      bubbleLeft: bubbleRect.left,
      bubbleRight: bubbleRect.right,
      senderLeft: senderRect.left,
      senderRight: senderRect.right,
      senderClientWidth: sender.clientWidth,
      senderScrollWidth: sender.scrollWidth,
    };
  });
  expect(longSenderGeometry.senderLeft).toBeGreaterThanOrEqual(
    longSenderGeometry.bubbleLeft,
  );
  expect(longSenderGeometry.senderRight).toBeLessThanOrEqual(
    longSenderGeometry.bubbleRight,
  );
  expect(longSenderGeometry.senderScrollWidth).toBeLessThanOrEqual(
    longSenderGeometry.senderClientWidth,
  );

  await page.setViewportSize({ width: 640, height: 720 });
  const overflow = await page.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
  }));
  expect(overflow.documentWidth).toBeLessThanOrEqual(overflow.viewportWidth);
});

test("saves task checkboxes from the timeline and renders single-Enter line breaks", async ({
  page,
  request,
  localApp,
}) => {
  const project = await createProject(request, localApp.url, {
    title: "Reading notes",
    accent: "moss",
  });
  const original =
    "Packing\nRemember the tickets\n\n- [ ] Tickets\n  - [X] Tickets\n\n`- [ ] literal`";
  const { id: noteId } = await addNote(
    request,
    localApp.url,
    project.id,
    original,
    Date.now(),
  );
  const open = page.getByRole("button", { name: "Open Reading notes" });
  await page.goto(localApp.url);
  await open.click();
  const article = page.getByRole("article");
  await expect(article.locator("p").first().locator("br")).toHaveCount(1);
  const tasks = article.getByRole("checkbox", { name: "Tickets" });
  await expect(tasks).toHaveCount(2);
  await expect(tasks.last()).toBeChecked();
  const checkboxStyle = (input: Element) => {
    const box = getComputedStyle(input);
    const tick = getComputedStyle(input, "::after");
    return {
      appearance: box.appearance,
      size: [box.width, box.height],
      radius: box.borderRadius,
      border: box.borderTop,
      fill: box.backgroundColor,
      tick: [tick.content, tick.borderBottom, tick.transform],
    };
  };
  const more = page.getByRole("button", { name: "More message actions" });
  await more.click();
  await page.getByRole("menuitem", { name: "Select messages" }).click();
  const selection = page.getByRole("checkbox", { name: /^Select message:/ });
  const checkedStyle = await selection.evaluate(checkboxStyle);
  await selection.uncheck();
  const uncheckedStyle = await selection.evaluate(checkboxStyle);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(await tasks.first().evaluate(checkboxStyle)).toEqual(uncheckedStyle);
  expect(await tasks.last().evaluate(checkboxStyle)).toEqual(checkedStyle);
  const noteUrl = `${localApp.url}/api/chats/${project.id}/notes/${noteId}`;
  const waitForSave = () =>
    page.waitForResponse(
      (response) =>
        response.request().method() === "PATCH" && response.url() === noteUrl,
    );
  await tasks.last().focus();
  const keyboardSave = waitForSave();
  await tasks.last().press("Space");
  await expect(tasks.last()).not.toBeChecked();
  expect((await keyboardSave).ok()).toBe(true);
  const pointerSave = waitForSave();
  await tasks.first().click();
  expect((await pointerSave).ok()).toBe(true);
  await expect(tasks.first()).toBeChecked();
  const saved = await request.get(`${localApp.url}/api/chats/${project.id}`);
  expect((await saved.json()).notes[0].body).toBe(
    original.replace("- [ ] Tickets", "- [x] Tickets").replace("[X]", "[ ]"),
  );
  await page.reload();
  await open.click();
  await expect(tasks.first()).toBeChecked();
  await expect(tasks.last()).not.toBeChecked();

  // A second client changes the source while this page still has an old body.
  const remoteBody = "- [ ] Changed elsewhere";
  expect(
    (await request.patch(noteUrl, { multipart: { body: remoteBody } })).ok(),
  ).toBe(true);
  await tasks.first().click();
  await expect(article.getByRole("alert")).toContainText(
    "changed in another window",
  );
  const refreshed = article.getByRole("checkbox", {
    name: "Changed elsewhere",
  });
  await expect(refreshed).not.toBeChecked();

  const edit = async () => {
    await page.getByRole("button", { name: "More message actions" }).click();
    await page.getByRole("menuitem", { name: "Edit message" }).click();
  };
  await edit();
  const editor = page.getByLabel("Edit message", { exact: true });
  await editor.fill("My unfinished edit");
  expect(
    (
      await request.patch(noteUrl, {
        multipart: { body: "- [x] Changed elsewhere" },
      })
    ).ok(),
  ).toBe(true);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/Your unsaved edit is still here/)).toBeVisible();
  await expect(editor).toHaveValue("My unfinished edit");
  await expect(refreshed).toBeChecked();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await edit();
  await expect(editor).toHaveValue("- [x] Changed elsewhere");
  await editor.fill("- [x] Changed elsewhere\nMy unfinished edit");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(article).toContainText("My unfinished edit");
});

test("formats Markdown selections in a compact, responsive composer strip", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  const project = await createProject(request, localApp.url, {
    title: `Markdown assistance ${testInfo.project.name}`,
    accent: "iris",
  });

  await page.goto(localApp.url);
  await page.getByRole("button", { name: `Open ${project.title}` }).click();

  const composer = page.getByLabel("Add a note");
  await expect(
    page.getByRole("heading", { name: project.title }),
  ).toBeVisible();
  if (testInfo.project.name === "mobile-webkit") {
    await expect(
      page.getByRole("button", { name: "Back to projects" }),
    ).toBeFocused();
  }
  await composer.fill("Remember this");
  await composer.evaluate((element) => element.setSelectionRange(9, 13));

  const toggle = page.getByRole("button", {
    name: "Show Markdown assistance",
  });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();

  const tools = page.getByRole("group", { name: "Markdown assistance" });
  await expect(tools.getByRole("button")).toHaveCount(10);
  expect(
    await tools.evaluate((element) => element.getBoundingClientRect().height),
  ).toBeLessThanOrEqual(46);
  await page.screenshot({
    path: testInfo.outputPath("markdown-assistance-open.png"),
    fullPage: true,
  });

  await tools.getByRole("button", { name: /Bold/ }).click();
  await expect(composer).toHaveValue("Remember **this**");
  await expect(composer).toBeFocused();
  expect(
    await composer.evaluate((element) => [
      element.selectionStart,
      element.selectionEnd,
    ]),
  ).toEqual([11, 15]);

  if (testInfo.project.name === "desktop-chromium") {
    await composer.fill("one\ntwo");
    await composer.selectText();
    const primaryModifier = await page.evaluate(() =>
      /Mac|iPhone|iPad|iPod/i.test(navigator.platform) ? "Meta" : "Control",
    );
    await composer.press(`${primaryModifier}+Shift+7`);
    await expect(composer).toHaveValue("1. one\n2. two");
  }

  await composer.fill("");
  await tools.getByRole("button", { name: /Inline code/ }).click();
  await page.keyboard.type("status");
  await expect(composer).toHaveValue("`status`");
  await composer.fill("const status = 1");
  await composer.selectText();
  await tools.getByRole("button", { name: "Code block" }).click();
  await expect(composer).toHaveValue("```\nconst status = 1\n```");
  await composer.fill("Quoted evidence");
  await composer.selectText();
  await tools.getByRole("button", { name: /Quote/ }).click();
  await tools.getByRole("button", { name: "Table" }).click();
  await page.getByRole("button", { name: /Add note/ }).click();

  await expect(page.locator(".message-bubble blockquote")).toContainText(
    "Quoted evidence",
  );
  await expect(page.locator(".message-bubble table")).toBeVisible();

  if (testInfo.project.name === "mobile-webkit") {
    await page.setViewportSize({ width: 320, height: 720 });
    await page.getByRole("button", { name: "More message actions" }).click();
    await expect(
      page.getByRole("menuitem", { name: /Edit message/ }),
    ).toBeVisible();
    await page.getByRole("menuitem", { name: /Edit message/ }).click();
    await expect(
      page.getByRole("group", { name: "Markdown assistance" }),
    ).toBeVisible();
    const mobileMetrics = await page.evaluate(() => {
      const strip = document.querySelector(".markdown-tools-scroll")!;
      const composer = document.querySelector(".composer")!;
      const composerRect = composer.getBoundingClientRect();
      const controls = Array.from(
        document.querySelectorAll<HTMLElement>(
          ".composer-bar button:not([hidden])",
        ),
      );
      return {
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
        stripClientWidth: strip.clientWidth,
        stripScrollWidth: strip.scrollWidth,
        overflowCue: getComputedStyle(
          document.querySelector(".markdown-tools-strip")!,
          "::after",
        ).content,
        controlsFit: controls.every((control) => {
          const rect = control.getBoundingClientRect();
          return (
            rect.left >= composerRect.left && rect.right <= composerRect.right
          );
        }),
      };
    });
    expect(mobileMetrics.documentWidth).toBeLessThanOrEqual(
      mobileMetrics.viewportWidth,
    );
    expect(mobileMetrics.stripScrollWidth).toBeGreaterThan(
      mobileMetrics.stripClientWidth,
    );
    expect(mobileMetrics.controlsFit).toBe(true);
    expect(mobileMetrics.overflowCue).toBe('"›"');
    await page.screenshot({
      path: testInfo.outputPath("markdown-assistance-320.png"),
      fullPage: true,
    });
  }
});

test("keeps the expanded editor, calendar and future clocks usable across desktop themes", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium");
  const project = await createProject(request, localApp.url, {
    title: "Field notes",
    accent: "moss-gradient",
  });
  const now = Date.now();
  await addNote(
    request,
    localApp.url,
    project.id,
    "The new route is ready. Meet at the north entrance.",
    now - 3600000,
  );
  await addNote(
    request,
    localApp.url,
    project.id,
    "Check the weather before we leave.",
    now + 3600000,
  );
  await request.patch(localApp.url + "/api/preferences", {
    data: { alwaysShowMessageTime: false },
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(localApp.url);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Open Field notes").click();
  const composer = page.getByLabel("Add a note", { exact: true });
  const clock = page.getByRole("img", { name: "Future message" });
  const time = page.locator(".message-row").last().locator("time");
  await expect(clock).toBeVisible();
  await expect(time).toHaveCSS("opacity", "0");
  await clock.hover();
  await expect(time).toHaveCSS("opacity", "1");
  await composer.fill(
    "## Weekend walk\n\nPack for a full day on the trail.\n\n- [ ] Water and lunch\n- [ ] Printed map\n- [ ] Train tickets",
  );
  await button("Show Markdown assistance").click();
  await expect(button("Expand composer")).toHaveCSS("width", "36px");
  await expect(button("Expand composer").locator("svg")).toHaveCSS(
    "width",
    "16px",
  );
  await button("Expand composer").click();
  await expect(button("Collapse composer").locator("svg")).toHaveCSS(
    "height",
    "16px",
  );
  await expect(composer).toHaveCSS("height", "312px");
  await expect(button("Collapse composer")).toBeInViewport({ ratio: 1 });
  await page.mouse.move(5, 5);
  for (const theme of ["light", "neutral", "dark"]) {
    await page.evaluate(
      (theme) => (document.documentElement.dataset.theme = theme),
      theme,
    );
    await expect(
      page.getByRole("separator", { name: "Future message" }),
    ).toBeInViewport();
    await page.screenshot({
      path: testInfo.outputPath("writing-" + theme + ".png"),
    });
  }
  await page.setViewportSize({ width: 1024, height: 540 });
  await expect(button("Collapse composer")).toBeInViewport({ ratio: 1 });
  await expect(button("Add note")).toBeInViewport({ ratio: 1 });
  await button("Choose timestamp").click();
  const picker = page.getByRole("dialog", { name: "Choose timestamp" });
  await expect(picker).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await picker.getByLabel("Message time", { exact: true }).fill("09:45");
  await picker.getByRole("button", { name: "Apply" }).click();
  await expect(
    page.getByRole("group", { name: "Active timestamp" }),
  ).toContainText("09:45");
  await expect(button("Filter by date")).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await button("Clear timestamp").click();
  await expect(button("Choose timestamp")).toBeFocused();
  await expect(composer).toHaveValue(/Train tickets$/);
  await button("Collapse composer").click();
});

test("extends the future glow across days and resizes it with the visible notes", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  const now = new Date(2031, 5, 3, 12).getTime();
  await page.clock.setFixedTime(now);
  const project = await createProject(request, localApp.url, {
    title: "Coastal trail",
    accent: "iris-gradient",
  });
  for (const [hours, body] of [
    [-1, "We have the trail map."],
    [1, "Pick up the rental bikes."],
    [3, "Meet at the lighthouse."],
    [24, "Check the ferry timetable at https://example.com/ferry"],
    [
      48,
      Array.from({ length: 20 }, (_, i) => `Day ${i + 1} · Route notes`).join(
        "\n",
      ),
    ],
  ] as const) {
    await addNote(
      request,
      localApp.url,
      project.id,
      body,
      now + hours * 3_600_000,
    );
  }
  await page.goto(localApp.url);
  await page.getByRole("button", { name: "Open Coastal trail" }).click();
  const divider = page.getByRole("separator", { name: "Future message" });
  const glow = page.locator(".future-message-glow");
  const rows = page.locator(".message-row");
  const checkGlow = async () => {
    await expect(glow).toHaveCSS("background-image", /linear-gradient/);
    const start = (await divider.boundingBox())!;
    const finish = (await rows.last().boundingBox())!;
    const area = (await glow.boundingBox())!;
    expect(area.y).toBeGreaterThanOrEqual(start.y);
    expect(area.y).toBeLessThanOrEqual(start.y + start.height);
    expect(area.y + area.height).toBeCloseTo(finish.y + finish.height, 0);
    return area.height;
  };
  await expect(rows).toHaveCount(5);
  const initial = await checkGlow();
  expect(initial).toBeGreaterThan(320);
  await page.screenshot({ path: testInfo.outputPath("future-glow.png") });
  await page.getByRole("button", { name: "Show more" }).click();
  expect(await checkGlow()).toBeGreaterThan(initial);
  await page.getByRole("button", { name: "Links 1", exact: true }).click();
  await expect(rows).toHaveCount(1);
  expect(await checkGlow()).toBeLessThan(initial);
});

test("uses the project accent for the Future message divider and clock", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  const now = Date.now();
  const project = await createProject(request, localApp.url, {
    title: `Future boundary ${testInfo.project.name}`,
    accent: "coral",
  });
  await addNote(
    request,
    localApp.url,
    project.id,
    "Already happened",
    now - 86_400_000,
  );
  await addNote(
    request,
    localApp.url,
    project.id,
    "Scheduled for tomorrow",
    now + 86_400_000,
  );

  await page.goto(localApp.url);
  const projectButton = page.getByRole("button", {
    name: `Open ${project.title}`,
  });
  await expect(projectButton).toHaveText(project.title);
  await projectButton.click();

  const futureBoundary = page.getByRole("separator", {
    name: "Future message",
  });
  await expect(futureBoundary).toBeAttached();
  await expect(
    page.locator(".message-list").getByText("Scheduled for tomorrow"),
  ).toBeVisible();
  await expect(
    page.locator(".message-list").getByText("Already happened"),
  ).toBeVisible();
  await expect(futureBoundary).toHaveText("Future message");
  const clock = page.getByRole("img", { name: "Future message" });
  await expect(clock).toHaveCount(1);
  await expect(clock).toBeVisible();
  const geometry = await futureBoundary.evaluate((marker) => {
    const rows = document.querySelectorAll(".message-row");
    const box = marker.getBoundingClientRect();
    const badge = marker.firstElementChild!;
    const style = getComputedStyle(badge);
    return {
      fits:
        rows[0].getBoundingClientRect().bottom <= box.top &&
        rows[1].getBoundingClientRect().top >= box.bottom,
      accent: style.getPropertyValue("--accent").trim(),
      coral: style.getPropertyValue("--coral").trim(),
      ink: style.color,
      border: style.borderTopStyle,
    };
  });
  expect(geometry.fits).toBe(true);
  expect(geometry.accent).toBeTruthy();
  expect(geometry.accent).toBe(geometry.coral);
  await expect(clock).toHaveCSS("color", geometry.ink);
  const shortFeedScroll = await page.locator(".history").evaluate((history) => {
    const element = history as HTMLElement;
    element.style.height = "300px";
    element.style.minHeight = "300px";
    element.style.maxHeight = "300px";
    const overflow = element.scrollHeight - element.clientHeight;
    element.scrollTop = element.scrollHeight;
    const historyBottom = element.getBoundingClientRect().bottom;
    const messageRows = element.querySelectorAll(".message-row");
    const lastMessageBottom =
      messageRows[messageRows.length - 1].getBoundingClientRect().bottom;
    const trailingGap = historyBottom - lastMessageBottom;
    element.style.removeProperty("height");
    element.style.removeProperty("min-height");
    element.style.removeProperty("max-height");
    element.scrollTop = 0;
    return { overflow, trailingGap };
  });
  expect(
    shortFeedScroll.overflow === 0 || shortFeedScroll.trailingGap <= 37,
  ).toBe(true);

  const pastMessage = page.locator(".message-row", {
    hasText: "Already happened",
  });
  await pastMessage.getByRole("button", { name: "Change labels" }).click();
  const pinCheckbox = pastMessage.getByRole("checkbox", { name: "Pin" });
  await expect(pinCheckbox).toBeVisible();
  await pinCheckbox.scrollIntoViewIfNeeded();
  const popoverIsTopmost = await pinCheckbox.evaluate((checkbox) => {
    const box = checkbox.getBoundingClientRect();
    const topmost = document.elementFromPoint(
      box.left + box.width / 2,
      box.top + box.height / 2,
    );
    return (
      checkbox.closest(".message-label-popover")?.contains(topmost) ?? false
    );
  });
  expect(popoverIsTopmost).toBe(true);
  await pinCheckbox.click();
  await expect(pinCheckbox).toBeChecked();
  await pastMessage.getByRole("button", { name: "Change labels" }).click();

  await page.emulateMedia({ forcedColors: "active" });
  await expect(page.locator(".future-message-glow")).toBeHidden();
  const forcedColorsBoundary = await page
    .locator(".future-message-boundary-surface")
    .evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        borderTopStyle: style.borderTopStyle,
        borderTopWidth: style.borderTopWidth,
      };
    });
  expect(forcedColorsBoundary.borderTopStyle).toBe("solid");
  expect(forcedColorsBoundary.borderTopWidth).toBe("1px");
  await page.emulateMedia({ forcedColors: "none" });

  await page.screenshot({
    path: testInfo.outputPath("future-message-boundary.png"),
    fullPage: true,
  });
});

test("switches and persists appearance themes from visual previews", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium");

  const project = await createProject(request, localApp.url, {
    title: "Theme review project",
    accent: "ocean",
  });
  await addNote(
    request,
    localApp.url,
    project.id,
    "**Decision**\n\nKeep the reading surface quiet in every theme.",
  );

  await page.goto(localApp.url);
  await page.getByRole("button", { name: `Open ${project.title}` }).click();
  await page.getByRole("button", { name: /Settings/ }).click();
  await page.getByRole("button", { name: /Backups/ }).click();
  await expect(
    page.getByRole("heading", { name: "Backup settings" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Appearance/ }).click();

  const previews = page.getByTestId("theme-preview");
  await expect(previews).toHaveCount(3);
  const previewBox = await previews.first().boundingBox();
  expect(previewBox?.width).toBeGreaterThan(220);
  expect(previewBox?.height).toBeGreaterThan(120);
  await expect(page.getByRole("radio", { name: /Light/ })).toBeChecked();

  await page.getByRole("radio", { name: /Neutral/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "neutral");
  await expect(page.getByRole("radio", { name: /Neutral/ })).toBeChecked();
  expect(
    await page.locator('meta[name="theme-color"]').getAttribute("content"),
  ).toBe("#30343a");

  await page.getByRole("button", { name: "Back to projects" }).click();
  await expect(
    page.getByRole("heading", { name: project.title }),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "neutral");

  await page.getByRole("button", { name: /Settings/ }).click();
  await expect(page.getByRole("heading", { name: "Appearance" })).toBeVisible();
  await page.getByRole("radio", { name: /Dark/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  await page.getByRole("button", { name: /Settings/ }).click();
  await page.getByRole("button", { name: /Backups/ }).click();
  await page.getByRole("button", { name: /Appearance/ }).click();
  await expect(page.getByRole("radio", { name: /Dark/ })).toBeChecked();

  for (const viewport of [
    { width: 1024, height: 768 },
    { width: 1920, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    const overflow = await page.evaluate(() => ({
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
    }));
    expect(overflow.documentWidth).toBeLessThanOrEqual(overflow.viewportWidth);
  }

  // A 640 CSS-pixel viewport exercises the same reflow pressure as a
  // 1280-pixel desktop window viewed at 200% zoom.
  await page.setViewportSize({ width: 640, height: 720 });
  await expect(page.getByRole("button", { name: /Appearance/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Backups/ })).toBeVisible();
  await expect(page.getByRole("radio", { name: /Dark/ })).toBeVisible();
  const zoomedOverflow = await page.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
  }));
  expect(zoomedOverflow.documentWidth).toBeLessThanOrEqual(
    zoomedOverflow.viewportWidth,
  );

  await page.getByRole("radio", { name: /Light/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("manages markdown messages and database backups from the UI", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  const suffix = `${viewportName(testInfo.project.name)}-${Date.now()}`;
  // Workers reuse a database across tests. Keep a second, same-named file in
  // this backup so the restore assertion must select its own project's bytes.
  const unrelatedProject = await createProject(request, localApp.url, {
    title: `Other backup source ${suffix}`,
    accent: "moss",
  });
  const unrelatedNote = await request.post(
    `${localApp.url}/api/chats/${unrelatedProject.id}/notes`,
    {
      multipart: {
        body: "Unrelated attachment",
        files: {
          name: "bundled-roadmap.txt",
          mimeType: "text/plain",
          buffer: Buffer.from("unrelated sidecar bytes"),
        },
      },
    },
  );
  expect(unrelatedNote.ok()).toBe(true);
  const exportedProject = await createProject(request, localApp.url, {
    title: `Backup source ${suffix}`,
    accent: "ocean",
  });
  await addNote(
    request,
    localApp.url,
    exportedProject.id,
    "**Decision**\n\nKeep the export restorable.",
  );

  await page.goto(localApp.url);
  await page
    .getByRole("button", { name: `Open ${exportedProject.title}` })
    .click();
  await expect(
    page.locator(".message-body strong", { hasText: "Decision" }),
  ).toBeVisible();

  const note = page.locator(".message-row").first();
  await note.getByRole("button", { name: "More message actions" }).click();
  await note.getByRole("menuitem", { name: "Edit message" }).click();
  await page
    .getByRole("textbox", { name: "Edit message" })
    .fill("Revised **decision**");
  await expect(page.getByLabel("Message time", { exact: true })).toBeHidden();
  await page.getByRole("button", { name: "Choose timestamp" }).click();
  await chooseTimestamp(page, "2026-08-29T09:00");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(
    page.locator(".message-body strong", { hasText: "decision" }),
  ).toBeVisible();
  await expect(page.getByText("August 29, 2026")).toBeVisible();

  page.once("dialog", (dialog) => dialog.accept());
  await note.getByRole("button", { name: "More message actions" }).click();
  await note.getByRole("menuitem", { name: "Delete message" }).click();
  await expect(page.locator(".message-list").getByText("Revised")).toBeHidden();

  const bundledAttachmentPath = testInfo.outputPath("bundled-roadmap.txt");
  writeFileSync(bundledAttachmentPath, "bundle sidecar bytes");
  // Exercise export after a slow upload, when the composer still shows the file.
  await page.route(
    `**/api/chats/${exportedProject.id}/draft`,
    async (route) => {
      if (route.request().method() === "PUT") {
        await new Promise((resolve) => setTimeout(resolve, 750));
      }
      await route.continue();
    },
  );
  await page
    .getByLabel("Attach files")
    .setInputFiles([
      bundledAttachmentPath,
      "branding/threadstr/picture-previews/earthrise-proof.jpg",
    ]);
  await page.getByLabel("Add a note").fill("Bundled attachment");
  await page.getByRole("button", { name: /Add note/ }).click();
  await expect(
    page.locator(".message-list").getByText("bundled-roadmap.txt"),
  ).toBeVisible();

  if (testInfo.project.name === "mobile-webkit") {
    await page.getByRole("button", { name: "Back to projects" }).click();
  }
  await page.getByRole("button", { name: /Settings/ }).click();
  await page.getByRole("button", { name: /Backups/ }).click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export all" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(
    /threadstr-\d{4}-\d{2}-\d{2}\.on-track-backup/,
  );
  const backupPath = await download.path();
  expect(backupPath).toBeTruthy();

  const extraProject = await createProject(request, localApp.url, {
    title: `Import should remove ${suffix}`,
    accent: "moss",
  });
  await page.getByRole("button", { name: "Back to projects" }).click();
  await page.reload();
  await expect(
    page.getByRole("button", { name: `Open ${extraProject.title}` }),
  ).toBeVisible();

  await page.getByRole("button", { name: /Settings/ }).click();
  await page.getByRole("button", { name: /Backups/ }).click();
  await page
    .getByLabel("Choose threadstr backup")
    .setInputFiles(backupPath ?? "");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("radio", { name: "Replace whole DB" }).check();
  await page.getByRole("button", { name: /Replace with selected/ }).click();
  await expect(page.getByRole("status")).toContainText("restored");
  await page.getByRole("button", { name: "Back to projects" }).click();

  await expect(
    page.getByRole("button", { name: `Open ${exportedProject.title}` }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: `Open ${extraProject.title}` }),
  ).toHaveCount(0);

  await page
    .getByRole("button", { name: `Open ${exportedProject.title}` })
    .click();
  await expect(page.getByText("bundled-roadmap.txt")).toBeVisible();

  await expect(
    page
      .getByRole("button", { name: "View earthrise-proof.jpg larger" })
      .locator("img"),
  ).toHaveJSProperty("naturalWidth", 1280);

  const activeDatabase = new Database(
    join(localApp.dataDirectory, "on-track.sqlite"),
    { readonly: true, fileMustExist: true },
  );
  try {
    expect(
      activeDatabase
        .prepare("SELECT name FROM pragma_table_info('note_attachments')")
        .pluck()
        .all(),
    ).not.toContain("content");
    const paths = activeDatabase
      .prepare(
        `SELECT attachment.storage_path
        FROM note_attachments attachment
        JOIN notes note ON note.id = attachment.note_id
        WHERE note.chat_id = ? AND attachment.filename = ?`,
      )
      .pluck()
      .all(exportedProject.id, "bundled-roadmap.txt") as string[];
    expect(paths).toHaveLength(1);
    const [storagePath] = paths;
    expect(storagePath).toMatch(/^attachments\/v1\/restore-/);
    expect(
      readFileSync(join(localApp.dataDirectory, storagePath), "utf8"),
    ).toBe("bundle sidecar bytes");
  } finally {
    activeDatabase.close();
  }
});

test("previews saved pictures inline and refreshes the larger view after an external edit", async ({
  page,
  localApp,
  request,
  isMobile,
}, testInfo) => {
  const project = await createProject(request, localApp.url, {
    title: "Gallery proofs",
    accent: "slate",
  });
  await page.goto(localApp.url);
  await page.getByRole("button", { name: "Open " + project.title }).click();
  const sampleBytes = readFileSync(
    "branding/threadstr/picture-previews/earthrise-proof.jpg",
  );
  const portrait = Buffer.from(
    await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 1200;
      canvas.height = 2400;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#726789";
      context.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/png").split(",")[1];
    }),
    "base64",
  );
  const attach = page.getByLabel("Attach files");
  const save = page.getByRole("button", { name: /Add note/ });
  const proof = {
    name: "earthrise.jpg",
    mimeType: "image/jpeg",
    buffer: sampleBytes,
  };
  const receipts = localApp.nativeActionReceipts().length;
  await attach.setInputFiles(proof);
  await save.click();
  const viewerButton = page.getByRole("button", {
    name: "View earthrise.jpg larger",
    exact: true,
  });
  const inline = viewerButton.locator("img");
  await expect(inline).toHaveJSProperty("naturalWidth", 1280);
  const wide = await viewerButton.boundingBox();
  expect(wide!.width).toBeGreaterThan(120);
  expect(wide!.width).toBeLessThanOrEqual(401);
  await page.getByRole("button", { name: "Files 1", exact: true }).click();
  await expect(inline).toHaveJSProperty("naturalHeight", 720);
  if (isMobile) await viewerButton.tap();
  else await viewerButton.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("img")).toHaveJSProperty("naturalWidth", 1280);
  if (isMobile) await dialog.getByRole("button", { name: /Close/ }).tap();
  else await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  if (!isMobile) await expect(viewerButton).toBeFocused();
  await page.reload();
  await page.getByRole("button", { name: "Open " + project.title }).click();
  await expect(inline).toHaveJSProperty("naturalHeight", 720);

  const picture = {
    name: "orientation.png",
    mimeType: "image/png",
    buffer: portrait,
  };
  const memo = {
    name: "gallery-spec.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("portrait and print"),
  };
  await attach.setInputFiles([
    picture,
    memo,
    { ...proof, name: "landscape.jpg" },
  ]);
  await save.click();
  const mixed = page.locator(".message-row").filter({ hasText: memo.name });
  const thumbs = mixed.getByRole("button", { name: /^View .+ larger$/ });
  await expect(thumbs).toHaveCount(2);
  await expect(thumbs.first().locator("img")).toHaveJSProperty(
    "naturalHeight",
    144,
  );
  await expect(thumbs.first().locator("img")).toHaveJSProperty(
    "naturalWidth",
    72,
  );
  await thumbs.first().click();
  await expect(dialog.locator("img")).toHaveJSProperty("naturalHeight", 2400);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(thumbs.last().locator("img")).toHaveJSProperty(
    "naturalWidth",
    1280,
  );
  await expect(thumbs.last()).toBeEnabled();
  expect((await thumbs.first().boundingBox())!.width).toBeLessThanOrEqual(97);
  await expect(mixed.locator(".attachment-copy strong")).toHaveText([
    picture.name,
    memo.name,
    "landscape.jpg",
  ]);
  await mixed.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("inline-picture-previews.png"),
    animations: "disabled",
  });

  // A changed JPEG at the same managed path must reload the same record.
  const stored = readAttachmentRow(
    localApp.dataDirectory,
    project.title,
    proof.name,
  );
  const imagePath = join(localApp.dataDirectory, stored.storagePath);
  writeFileSync(
    imagePath,
    readFileSync("branding/threadstr/picture-previews/earthrise-source.jpg"),
  );
  const edited = new Date(stored.modifiedAt + 5000);
  utimesSync(imagePath, edited, edited);
  await viewerButton.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(inline).toHaveJSProperty("naturalWidth", 1200);
  await expect(mixed.locator(".attachment-copy strong")).toHaveText([
    picture.name,
    memo.name,
    "landscape.jpg",
  ]);
  const row = page.locator(".message-row").filter({ has: viewerButton });
  await row.getByRole("button", { name: "More message actions" }).click();
  await row.getByRole("menuitem", { name: "Select messages" }).click();
  await expect(row.getByRole("checkbox")).toBeChecked();
  await viewerButton.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(row.getByRole("checkbox")).toBeChecked();
  expect(localApp.nativeActionReceipts()).toHaveLength(receipts);
});

test("opens a saved picture in the owning subthread from project search", async ({
  page,
  localApp,
  request,
}) => {
  const root = await createProject(request, localApp.url, {
    title: "Gallery archive",
    accent: "iris",
  });
  const base = localApp.url + "/api/chats/";
  const child = await (
    await request.post(base + root.id + "/subthreads", {
      data: { title: "Original photographs" },
    })
  ).json();
  await request.post(base + child.id + "/notes", {
    multipart: {
      body: "Lunar horizon",
      files: {
        name: "earthrise.jpg",
        mimeType: "image/jpeg",
        buffer: readFileSync(
          "branding/threadstr/picture-previews/earthrise-source.jpg",
        ),
      },
    },
  });
  await page.goto(localApp.url);
  await page
    .getByRole("button", { name: "Open " + root.title, exact: true })
    .click();
  await page
    .getByRole("button", { name: "Search messages", exact: true })
    .click();
  await page
    .getByRole("searchbox", { name: "Search messages" })
    .fill("Lunar horizon");
  await page.getByRole("checkbox", { name: "Project", exact: true }).check();
  const result = page
    .locator(".project-search-result")
    .filter({ hasText: "earthrise.jpg" });
  await result.getByRole("button", { name: "Open message in history" }).click();
  const picture = page.getByRole("button", {
    name: "View earthrise.jpg larger",
  });
  await expect(picture.locator("img")).toHaveJSProperty("naturalWidth", 1200);
  await expect(page.locator(".chat-heading")).toContainText(
    "Original photographs",
  );
});

test("adds an attachment message and filters history by files", async ({
  page,
  localApp,
}, testInfo) => {
  const suffix = `${viewportName(testInfo.project.name)}-${Date.now()}`;
  const projectTitle = `Attachments ${suffix}`;
  const attachmentPath = testInfo.outputPath("roadmap.txt");
  writeFileSync(attachmentPath, "roadmap bytes");

  await page.goto(localApp.url);
  await page.getByRole("button", { name: "New project" }).click();
  await page.getByLabel("Project name").fill(projectTitle);
  await page.getByRole("button", { name: "Create project" }).click();

  await expect(page.getByRole("heading", { name: projectTitle })).toBeVisible();
  if (testInfo.project.name === "mobile-webkit") {
    await expect(
      page.getByRole("button", { name: "Back to projects" }),
    ).toBeFocused();
  }
  await page.getByLabel("Add a note").fill("Plain status");
  await page.getByRole("button", { name: /Add note/ }).click();
  await expect(
    page.locator(".message-list").getByText("Plain status"),
  ).toBeVisible();

  await page.getByLabel("Attach files").setInputFiles(attachmentPath);
  await expect(page.getByText("roadmap.txt")).toBeVisible();
  await page.getByLabel("Add a note").fill("Roadmap context");
  await page.getByRole("button", { name: /Add note/ }).click();

  await expect(
    page.locator(".message-list").getByText("Roadmap context"),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Files 1" })).toBeVisible();
  await page.getByRole("button", { name: "Files 1" }).click();
  await expect(
    page.locator(".message-list").getByText("Plain status"),
  ).toBeHidden();
  await expect(
    page.locator(".message-list").getByText("Roadmap context"),
  ).toBeVisible();

  await expect(
    page.getByRole("button", { name: "Open roadmap.txt" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Show roadmap.txt in Folder" }),
  ).toBeVisible();
  const nativeActionReceiptOffset = localApp.nativeActionReceipts().length;
  const attachmentCard = page.locator(".attachment-card");
  await expect(attachmentCard).toHaveCount(1);
  expect(
    await attachmentCard.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);

  const beforeEdit = readAttachmentRow(
    localApp.dataDirectory,
    projectTitle,
    "roadmap.txt",
  );
  expect(beforeEdit.storagePath).toMatch(
    /^attachments\/v1\/[^/]+\/[^/]+\/roadmap\.txt$/,
  );
  const managedPath = realpathSync(
    join(localApp.dataDirectory, beforeEdit.storagePath),
  );
  const containingDirectory = realpathSync(dirname(managedPath));

  await page.getByRole("button", { name: "Open roadmap.txt" }).click();
  await expect
    .poll(() =>
      localApp.nativeActionReceipts().slice(nativeActionReceiptOffset),
    )
    .toEqual([{ action: "open", path: managedPath }]);
  await page
    .getByRole("button", { name: "Show roadmap.txt in Folder" })
    .click();
  await expect
    .poll(() =>
      localApp.nativeActionReceipts().slice(nativeActionReceiptOffset),
    )
    .toEqual([
      { action: "open", path: managedPath },
      {
        action: "reveal",
        path: managedPath,
        containingDirectory,
      },
    ]);

  const editedContent = "externally edited roadmap bytes";
  const editedByteSize = Buffer.byteLength(editedContent);
  const editedTime = new Date(
    Math.max(Date.now() + 5_000, beforeEdit.modifiedAt + 5_000),
  );
  writeFileSync(managedPath, editedContent);
  utimesSync(managedPath, editedTime, editedTime);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));

  await expect(attachmentCard.locator("small")).toContainText(
    `${editedByteSize} B`,
  );
  await expect
    .poll(
      () =>
        readAttachmentRow(localApp.dataDirectory, projectTitle, "roadmap.txt")
          .byteSize,
    )
    .toBe(editedByteSize);
  const afterFocus = readAttachmentRow(
    localApp.dataDirectory,
    projectTitle,
    "roadmap.txt",
  );
  expect(afterFocus.id).toBe(beforeEdit.id);
  expect(afterFocus.noteId).toBe(beforeEdit.noteId);
  expect(afterFocus.storagePath).toBe(beforeEdit.storagePath);
  expect(afterFocus.modifiedAt).toBeGreaterThan(beforeEdit.modifiedAt);
  expect(readFileSync(managedPath, "utf8")).toBe(editedContent);
  const afterFocusResponse = await page.request.get(
    `${localApp.url}/api/chats/${encodeURIComponent(afterFocus.chatId)}`,
  );
  expect(afterFocusResponse.ok()).toBe(true);
  const afterFocusDetail = (await afterFocusResponse.json()) as {
    notes: Array<{
      attachments?: Array<{
        id: string;
        byteSize: number;
        modifiedAt: number;
        status: string;
      }>;
    }>;
  };
  expect(
    afterFocusDetail.notes
      .flatMap((note) => note.attachments ?? [])
      .find((attachment) => attachment.id === afterFocus.id),
  ).toMatchObject({
    id: beforeEdit.id,
    byteSize: editedByteSize,
    modifiedAt: afterFocus.modifiedAt,
    status: "available",
  });

  await localApp.restart();
  await page.goto(localApp.url);
  await page.getByRole("button", { name: `Open ${projectTitle}` }).click();
  await expect(
    page.locator(".message-list").getByText("Roadmap context"),
  ).toBeVisible();
  await expect(page.getByText("roadmap.txt")).toBeVisible();
  await expect(page.locator(".attachment-card small")).toContainText(
    `${editedByteSize} B`,
  );
  expect(
    readAttachmentRow(localApp.dataDirectory, projectTitle, "roadmap.txt"),
  ).toEqual(afterFocus);
  expect(readFileSync(managedPath, "utf8")).toBe(editedContent);
  await expect(
    page.getByRole("button", { name: "Open roadmap.txt" }),
  ).toBeEnabled();
  expect(
    localApp.nativeActionReceipts().slice(nativeActionReceiptOffset),
  ).toHaveLength(2);
});

test("configures, applies, filters, and retains project message labels", async ({
  page,
  localApp,
}, testInfo) => {
  const suffix = `${viewportName(testInfo.project.name)}-${Date.now()}`;
  const projectTitle = `Labels ${suffix}`;

  await page.goto(localApp.url);
  await page.getByRole("button", { name: "New project" }).click();
  await page.getByLabel("Project name").fill(projectTitle);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { name: projectTitle })).toBeVisible();
  if (testInfo.project.name === "mobile-webkit") {
    await expect(
      page.getByRole("button", { name: "Back to projects" }),
    ).toBeFocused();
  }
  await page.getByLabel("Add a note").fill("Escalate the rollout risk");
  await page.getByRole("button", { name: /Add note/ }).click();

  await expect(page.getByRole("button", { name: "Tasks, 0" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Milestone 0" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Risk/ })).toHaveCount(0);
  const filesFilter = page.getByRole("button", { name: "Files 0" });
  await expect(filesFilter.locator(".history-filter-icon svg")).toBeVisible();
  await expect(filesFilter.locator(".history-filter-count")).toHaveText("0");

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(
    page.getByRole("group", { name: "Project labels" }),
  ).toBeVisible();
  await page.getByRole("checkbox", { name: "Risk" }).check();
  await page.getByRole("button", { name: "Save changes" }).click();

  const message = page.locator(".message-row").first();
  await message.getByRole("button", { name: "Change labels" }).click();
  await message.getByRole("checkbox", { name: "Pin" }).click();
  await expect(message.getByRole("checkbox", { name: "Pin" })).toBeChecked();
  await message.getByRole("checkbox", { name: "Attention" }).click();
  await expect(
    message.getByRole("checkbox", { name: "Attention" }),
  ).toBeChecked();
  await message.getByRole("checkbox", { name: "Risk" }).click();
  await expect(message.getByRole("checkbox", { name: "Risk" })).toBeChecked();
  const pinLabel = message.locator('.message-label[data-label="pin"]');
  const attentionLabel = message.locator(
    '.message-label[data-label="attention"]',
  );
  await expect(pinLabel).toBeVisible();
  await expect(pinLabel).toHaveAttribute("aria-label", "Pin");
  await expect(pinLabel).toHaveText("");
  await expect(pinLabel).toHaveCSS("border-top-width", "0px");
  await expect(attentionLabel).toHaveAttribute("aria-label", "Attention");
  await expect(attentionLabel).toHaveText("");
  await expect(attentionLabel).toHaveCSS("border-top-width", "0px");
  await expect(attentionLabel.locator(".attention-dot--today")).toBeVisible();
  await expect(
    message.locator('.message-label[data-label="risk"]'),
  ).toContainText("⚠️Risk");
  await expect(page.getByRole("button", { name: "Pin 1" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Attention 1" })).toContainText(
    "Alert",
  );
  await expect(page.getByRole("button", { name: "Risk 1" })).toBeVisible();
  await page.getByRole("button", { name: "Risk 1" }).click();
  await expect(
    page.locator(".message-list").getByText("Escalate the rollout risk"),
  ).toBeVisible();

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("checkbox", { name: "Risk" }).uncheck();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("button", { name: /Risk/ })).toHaveCount(0);
  await expect(
    message.locator('.message-label[data-label="risk"]'),
  ).toBeVisible();
  await message.getByRole("button", { name: "Change labels" }).click();
  await expect(
    message.getByRole("checkbox", { name: "Risk (inactive)" }),
  ).toBeChecked();

  await localApp.restart();
  await page.goto(localApp.url);
  await page.getByRole("button", { name: `Open ${projectTitle}` }).click();
  await expect(page.getByRole("button", { name: "Pin 1" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Risk/ })).toHaveCount(0);
  await expect(page.locator('.message-label[data-label="risk"]')).toBeVisible();
  await page.getByRole("button", { name: "Change labels" }).click();
  await expect(
    page.getByRole("checkbox", { name: "Risk (inactive)" }),
  ).toBeChecked();
  await page.mouse.move(1, 1);
  await expect(page.locator(".message-actions").first()).toHaveCSS(
    "opacity",
    testInfo.project.name === "mobile-webkit" ? "1" : "0",
  );
  await page.screenshot({
    path: testInfo.outputPath("labels-workspace.png"),
    fullPage: true,
  });
});

test("keeps project and note collections inside their own scroll panes", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  const compact = testInfo.project.name === "mobile-webkit";
  await page.setViewportSize(
    compact ? { width: 390, height: 560 } : { width: 1440, height: 620 },
  );

  const suffix = `${viewportName(testInfo.project.name)}-${Date.now()}`;
  let targetProject = { id: "", title: "" };
  for (let index = 1; index <= 18; index += 1) {
    const project = await createProject(page.request, localApp.url, {
      title: `Overflow ${suffix} ${String(index).padStart(2, "0")}`,
      accent: index % 2 === 0 ? "ocean" : "moss",
    });
    if (index === 18) targetProject = project;
  }
  for (let index = 1; index <= 24; index += 1) {
    await addNote(
      request,
      localApp.url,
      targetProject.id,
      `Long scrolling note ${index}. ${"This note is intentionally long enough to occupy vertical space. ".repeat(2)}`,
    );
  }

  await page.goto(localApp.url);
  // The home heading can be hidden while the project list is still loading.
  const openTarget = page.getByRole("button", {
    name: `Open ${targetProject.title}`,
    exact: true,
  });
  await expect(openTarget).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Choose a project to continue." }),
  ).toBeVisible({ visible: !compact });

  const railBefore = await page.evaluate(() => {
    const railHeader = document.querySelector(".rail-header")!;
    const sectionLabel = document.querySelector(".rail-section-label")!;
    const list = document.querySelector(".project-list")!;
    const footer = document.querySelector(".local-footnote")!;
    const toBox = (element: Element): Box => {
      const rect = element.getBoundingClientRect();
      return {
        top: rect.top,
        bottom: rect.bottom,
        height: rect.height,
        left: rect.left,
        right: rect.right,
        width: rect.width,
      };
    };
    const toScroll = (element: Element): ScrollMetrics => ({
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
      top: element.getBoundingClientRect().top,
      bottom: element.getBoundingClientRect().bottom,
    });
    return {
      viewportHeight: window.innerHeight,
      documentHeight: document.documentElement.scrollHeight,
      bodyHeight: document.body.scrollHeight,
      header: toBox(railHeader),
      label: toBox(sectionLabel),
      list: toScroll(list),
      footer: toBox(footer),
    };
  });
  expect(railBefore.list.scrollHeight).toBeGreaterThan(
    railBefore.list.clientHeight,
  );
  expect(railBefore.documentHeight).toBeLessThanOrEqual(
    railBefore.viewportHeight + 2,
  );
  expect(railBefore.bodyHeight).toBeLessThanOrEqual(
    railBefore.viewportHeight + 2,
  );
  expect(railBefore.header.top).toBeGreaterThanOrEqual(0);
  expect(railBefore.footer.bottom).toBeLessThanOrEqual(
    railBefore.viewportHeight + 1,
  );

  const railAfter = await page.evaluate(() => {
    const list = document.querySelector(".project-list")!;
    list.scrollTop = list.scrollHeight;
    const railHeader = document.querySelector(".rail-header")!;
    const sectionLabel = document.querySelector(".rail-section-label")!;
    const footer = document.querySelector(".local-footnote")!;
    return {
      headerTop: railHeader.getBoundingClientRect().top,
      labelTop: sectionLabel.getBoundingClientRect().top,
      footerBottom: footer.getBoundingClientRect().bottom,
    };
  });
  expect(railAfter.headerTop).toBeCloseTo(railBefore.header.top, 0);
  expect(railAfter.labelTop).toBeLessThan(railBefore.label.top);
  expect(railAfter.footerBottom).toBeCloseTo(railBefore.footer.bottom, 0);

  await openTarget.click();
  await expect(
    page.getByRole("heading", { name: targetProject.title }),
  ).toBeVisible();

  const workspaceBefore = await page.evaluate(() => {
    const chatHeader = document.querySelector(".chat-header")!;
    const history = document.querySelector(".history")!;
    const composer = document.querySelector(".composer-wrap")!;
    const toBox = (element: Element): Box => {
      const rect = element.getBoundingClientRect();
      return {
        top: rect.top,
        bottom: rect.bottom,
        height: rect.height,
        left: rect.left,
        right: rect.right,
        width: rect.width,
      };
    };
    const toScroll = (element: Element): ScrollMetrics => ({
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
      top: element.getBoundingClientRect().top,
      bottom: element.getBoundingClientRect().bottom,
    });
    return {
      viewportHeight: window.innerHeight,
      documentHeight: document.documentElement.scrollHeight,
      bodyHeight: document.body.scrollHeight,
      header: toBox(chatHeader),
      history: toScroll(history),
      composer: toBox(composer),
    };
  });
  expect(workspaceBefore.history.scrollHeight).toBeGreaterThan(
    workspaceBefore.history.clientHeight,
  );
  expect(workspaceBefore.documentHeight).toBeLessThanOrEqual(
    workspaceBefore.viewportHeight + 2,
  );
  expect(workspaceBefore.bodyHeight).toBeLessThanOrEqual(
    workspaceBefore.viewportHeight + 2,
  );
  expect(workspaceBefore.header.top).toBeGreaterThanOrEqual(0);
  expect(workspaceBefore.composer.bottom).toBeLessThanOrEqual(
    workspaceBefore.viewportHeight + 1,
  );

  const workspaceAfter = await page.evaluate(() => {
    const history = document.querySelector(".history")!;
    history.scrollTop = history.scrollHeight;
    const chatHeader = document.querySelector(".chat-header")!;
    const composer = document.querySelector(".composer-wrap")!;
    const lastMessage = [...document.querySelectorAll(".message-row")].at(-1)!;
    return {
      headerTop: chatHeader.getBoundingClientRect().top,
      composerBottom: composer.getBoundingClientRect().bottom,
      historyBottom: history.getBoundingClientRect().bottom,
      lastMessageBottom: lastMessage.getBoundingClientRect().bottom,
    };
  });
  expect(workspaceAfter.headerTop).toBeCloseTo(workspaceBefore.header.top, 0);
  expect(workspaceAfter.composerBottom).toBeCloseTo(
    workspaceBefore.composer.bottom,
    0,
  );
  expect(workspaceAfter.lastMessageBottom).toBeLessThanOrEqual(
    workspaceAfter.historyBottom + 1,
  );
});

test("opens near current work and restores each chat reading position", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  const project = await createProject(request, localApp.url, {
    title: "Reading position",
    accent: "ocean",
  });
  const other = await createProject(request, localApp.url, {
    title: "Other reading",
    accent: "moss",
  });
  const now = Date.now();
  for (let index = 0; index < 20; index += 1) {
    await addNote(
      request,
      localApp.url,
      project.id,
      `Past context ${index}. ${index === 10 ? "Long context paragraph.\n\n".repeat(90) : "Earlier work context. ".repeat(8)}`,
      now - (20 - index) * 60_000,
    );
  }
  for (let index = 0; index < 8; index += 1) {
    await addNote(
      request,
      localApp.url,
      project.id,
      `Future task ${index}. ${"Next work context. ".repeat(4)}`,
      now + (index + 1) * 86_400_000,
    );
  }
  for (let index = 0; index < 15; index += 1) {
    await addNote(
      request,
      localApp.url,
      other.id,
      `Other past ${index}. ${"Context. ".repeat(20)}`,
      now - (15 - index) * 60_000,
    );
  }
  const goHome = async () => {
    if (testInfo.project.name === "mobile-webkit")
      await page.getByRole("button", { name: "Back to projects" }).click();
    else await page.getByRole("link", { name: "Home", exact: true }).click();
  };
  await page.goto(localApp.url);
  await page.getByRole("button", { name: `Open ${project.title}` }).click();
  const history = page.locator(".history");
  const initialGeometry = () =>
    history.evaluate((element) => {
      const rows = [...element.querySelectorAll<HTMLElement>(".message-row")];
      const first = rows
        .find((row) => row.textContent?.includes("Future task 0"))!
        .getBoundingClientRect();
      const second = rows
        .find((row) => row.textContent?.includes("Future task 1"))!
        .getBoundingClientRect();
      const lastPast = rows
        .find((row) => row.textContent?.includes("Past context 19"))!
        .getBoundingClientRect();
      const box = element.getBoundingClientRect();
      return {
        scrollTop: element.scrollTop,
        firstBottom: first.bottom,
        secondTop: second.top,
        pastBottom: lastPast.bottom,
        top: box.top,
        bottom: box.bottom,
      };
    });
  await expect
    .poll(async () => (await initialGeometry()).scrollTop)
    .toBeGreaterThan(300);
  const initial = await initialGeometry();
  expect(initial.firstBottom).toBeLessThanOrEqual(initial.bottom + 2);
  expect(initial.firstBottom).toBeGreaterThan(initial.top);
  expect(initial.secondTop).toBeGreaterThanOrEqual(initial.bottom - 2);
  expect(initial.pastBottom).toBeGreaterThan(initial.top);

  await history.evaluate(async (element) => {
    element.scrollTop = 310;
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  });
  const remembered = await history.evaluate((element) => element.scrollTop);
  await goHome();
  await page.getByRole("button", { name: `Open ${other.title}` }).click();
  await expect
    .poll(() =>
      history.evaluate(
        (element) =>
          element.scrollHeight - element.clientHeight - element.scrollTop,
      ),
    )
    .toBeLessThan(2);
  await goHome();
  await page.getByRole("button", { name: `Open ${project.title}` }).click();
  await expect
    .poll(() => history.evaluate((element) => element.scrollTop))
    .toBeCloseTo(remembered, 0);

  await page.getByRole("button", { name: "Links 0", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "No links yet." }),
  ).toBeVisible();
  await goHome();
  await page.getByRole("button", { name: `Open ${project.title}` }).click();
  await expect
    .poll(() => history.evaluate((element) => element.scrollTop))
    .toBeCloseTo(remembered, 0);
  await page
    .getByLabel("Add a note")
    .fill("Typing must not move reading position");
  await expect
    .poll(() => history.evaluate((element) => element.scrollTop))
    .toBeCloseTo(remembered, 0);
  await page.getByLabel("Add a note").fill("");
  const longRow = page
    .locator(".message-row")
    .filter({ hasText: "Past context 10." });
  await longRow.getByRole("button", { name: "Show more" }).click();
  await history.evaluate(async (element) => {
    const row = [...element.querySelectorAll<HTMLElement>(".message-row")].find(
      (row) => row.textContent?.includes("Past context 10."),
    )!;
    element.scrollTop +=
      row.getBoundingClientRect().top -
      element.getBoundingClientRect().top +
      700;
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  });
  await goHome();
  await page.getByRole("button", { name: `Open ${project.title}` }).click();
  await expect
    .poll(() =>
      longRow.evaluate(
        (row) =>
          row.getBoundingClientRect().bottom -
          row.closest(".history")!.getBoundingClientRect().top,
      ),
    )
    .toBeGreaterThan(0);
  await expect(
    longRow.getByRole("button", { name: "Show more" }),
  ).toBeVisible();
});

test("uses Home, quiet section disclosures, title-only rows, and the Links filter", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  const project = await createProject(request, localApp.url, {
    title: "Useful references",
    accent: "ocean",
  });
  await request.put(`${localApp.url}/api/chats/${project.id}/pin`);
  await addNote(request, localApp.url, project.id, "A plain note");
  await addNote(
    request,
    localApp.url,
    project.id,
    "### Header\n\n**bold text** [Guide](https://example.com)",
  );
  const other = await createProject(request, localApp.url, {
    title: "Other project",
    accent: "moss",
  });
  await page.goto(localApp.url);
  const pinned = page.getByRole("button", { name: "Pinned", exact: true });
  const projects = page.getByRole("button", { name: "Projects", exact: true });
  await expect(
    page.getByRole("button", { name: `Open ${project.title}` }),
  ).toHaveText(project.title);
  if (testInfo.project.name === "desktop-chromium") {
    await page.getByRole("link", { name: "Home", exact: true }).hover();
    await expect(pinned.locator("svg")).toHaveCSS("opacity", "0");
    await pinned.hover();
    await expect(pinned.locator("svg")).toHaveCSS("opacity", "1");
  } else {
    await expect(pinned.locator("svg")).toHaveCSS("opacity", "1");
  }
  await pinned.focus();
  await page.keyboard.press("Enter");
  await expect(pinned).toHaveAttribute("aria-expanded", "false");
  await expect(pinned.locator("svg")).toHaveCSS(
    "transform",
    "matrix(0, -1, 1, 0, 0, 0)",
  );
  await expect(
    page.getByRole("button", { name: `Open ${project.title}` }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: `Open ${other.title}` }),
  ).toBeVisible();
  await projects.click();
  await expect(
    page.getByRole("button", { name: `Open ${other.title}` }),
  ).toHaveCount(0);
  await pinned.click();
  await expect(pinned.locator("svg")).toHaveCSS("transform", "none");
  await page.getByRole("button", { name: `Open ${project.title}` }).click();
  await page.getByRole("button", { name: "Links 1", exact: true }).click();
  await expect(page.locator(".history article")).toHaveCount(1);
  await expect(
    page.locator(".history").getByRole("link", { name: "Guide" }),
  ).toHaveAttribute("href", "https://example.com");
  const composer = page.getByLabel("Add a note");
  await composer.fill("One\nTwo\nThree\nFour\nFive\nSix\nSeven\nEight");
  await expect(composer).toHaveCSS("overflow-y", "hidden");
  const eight = await composer.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      actual: element.clientHeight,
      expected:
        parseFloat(style.lineHeight) * 8 +
        parseFloat(style.paddingTop) +
        parseFloat(style.paddingBottom),
    };
  });
  expect(eight.actual).toBeCloseTo(eight.expected, 0);
  await composer.fill("One\nTwo\nThree\nFour\nFive\nSix\nSeven\nEight\nNine");
  await expect(composer).toHaveCSS("overflow-y", "auto");
  expect(await composer.evaluate((element) => element.clientHeight)).toBe(
    eight.actual,
  );
  await composer.fill("");
  await page.screenshot({ path: testInfo.outputPath("navigation-polish.png") });
  if (testInfo.project.name === "mobile-webkit")
    await page.getByRole("button", { name: "Back to projects" }).click();
  await page.getByRole("link", { name: "Home", exact: true }).click();
  if (testInfo.project.name === "desktop-chromium")
    await expect(
      page.getByRole("heading", { name: "Choose a project to continue." }),
    ).toBeVisible();
  await expect(projects).toHaveAttribute("aria-expanded", "false");
});

test("keeps keyboard focus when a project moves into a collapsed section", async ({
  page,
  request,
  localApp,
}) => {
  const pinned = await createProject(request, localApp.url, {
    title: "Pinned focus",
    accent: "ocean",
  });
  const project = await createProject(request, localApp.url, {
    title: "Moving focus",
    accent: "moss",
  });
  const response = await request.put(
    `${localApp.url}/api/chats/${pinned.id}/pin`,
  );
  expect(response.ok()).toBe(true);
  await page.goto(localApp.url);
  const pinnedHeader = page.getByRole("button", {
    name: "Pinned",
    exact: true,
  });
  const projectsHeader = page.getByRole("button", {
    name: "Projects",
    exact: true,
  });
  await pinnedHeader.click();
  await page
    .getByRole("button", { name: `Open ${project.title}`, exact: true })
    .focus();
  await page
    .getByRole("button", { name: `Pin ${project.title}`, exact: true })
    .focus();
  await page.keyboard.press("Enter");
  await expect(pinnedHeader).toBeFocused();
  await projectsHeader.click();
  await pinnedHeader.click();
  await page
    .getByRole("button", { name: `Open ${project.title}`, exact: true })
    .focus();
  await page
    .getByRole("button", { name: `Pin ${project.title}`, exact: true })
    .focus();
  await page.keyboard.press("Enter");
  await expect(projectsHeader).toBeFocused();
});

test("drops files into new and edited messages with a visible target", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium");
  const project = await createProject(request, localApp.url, {
    title: "Dropped attachments",
    accent: "ocean",
  });
  await page.goto(localApp.url);
  await page.getByRole("button", { name: `Open ${project.title}` }).click();
  const composer = page.locator(".composer");
  await page.getByLabel("Add a note").fill("Keep this draft while dropping");

  const firstDrop = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(
      new File(["original file"], "original.txt", { type: "text/plain" }),
    );
    return transfer;
  });
  await page
    .locator(".history")
    .dispatchEvent("dragenter", { dataTransfer: firstDrop });
  const addPrompt = page.getByText("Drop files here to attach", {
    exact: true,
  });
  await expect(addPrompt).toBeVisible();
  await composer.dispatchEvent("dragenter", { dataTransfer: firstDrop });
  await composer.dispatchEvent("dragover", { dataTransfer: firstDrop });
  await expect(addPrompt).toBeVisible();
  await composer.dispatchEvent("drop", { dataTransfer: firstDrop });
  await expect(addPrompt).toBeHidden();
  await expect(page.getByLabel("Add a note")).toHaveValue(
    "Keep this draft while dropping",
  );
  await expect(composer.locator(".pending-attachment")).toHaveCount(1);
  await expect(page.locator(".message-row")).toHaveCount(0);
  await page.getByRole("button", { name: "Add note", exact: true }).click();
  const message = page.locator(".message-row");
  await expect(message.locator(".attachment-card")).toHaveCount(1);
  await message.getByRole("button", { name: "More message actions" }).click();
  await message.getByRole("menuitem", { name: "Edit message" }).click();
  const secondDrop = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(
      new File(["added file"], "added.txt", { type: "text/plain" }),
    );
    return transfer;
  });
  await page
    .locator(".history")
    .dispatchEvent("dragenter", { dataTransfer: secondDrop });
  await expect(
    page.getByText("Drop files here to attach to this message", {
      exact: true,
    }),
  ).toBeVisible();
  await composer.dispatchEvent("dragover", { dataTransfer: secondDrop });
  await composer.dispatchEvent("drop", { dataTransfer: secondDrop });
  await expect(composer.locator(".pending-attachment")).toHaveCount(2);
  await expect(
    composer.getByText("original.txt", { exact: true }),
  ).toBeVisible();
  await expect(composer.getByText("added.txt", { exact: true })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Edit message" })).toHaveValue(
    "Keep this draft while dropping",
  );
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(message.locator(".attachment-card")).toHaveCount(2);
  await page.reload();
  await page.getByRole("button", { name: `Open ${project.title}` }).click();
  await expect(
    message.getByRole("button", { name: "Open original.txt", exact: true }),
  ).toBeVisible();
  await expect(
    message.getByRole("button", { name: "Open added.txt", exact: true }),
  ).toBeVisible();
  await firstDrop.dispose();
  await secondDrop.dispose();
});

test("keeps full-width add and edit text above the composer toolbar", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  const project = await createProject(request, localApp.url, {
    title: "Full width composer",
    accent: "ocean",
  });
  await addNote(request, localApp.url, project.id, "An editable message");
  await page.goto(localApp.url);
  await page.getByRole("button", { name: `Open ${project.title}` }).click();
  await expect(
    page.getByRole("heading", { name: project.title }),
  ).toBeVisible();
  if (testInfo.project.name === "mobile-webkit") {
    await expect(
      page.getByRole("button", { name: "Back to projects" }),
    ).toBeFocused();
  }
  const widths =
    testInfo.project.name === "desktop-chromium"
      ? [1440, 1024, 800]
      : [390, 320];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    const textarea = page.locator("[data-composer-textarea]");
    const readLayout = () =>
      page.locator(".composer").evaluate((element) => {
        const field = element
          .querySelector("textarea")!
          .getBoundingClientRect();
        const bar = element
          .querySelector(".composer-bar")!
          .getBoundingClientRect();
        const tools = element
          .querySelector(".composer-tools")!
          .getBoundingClientRect();
        const shell = element.getBoundingClientRect();
        const buttons = [
          ...element.querySelectorAll(".composer-bar button"),
        ].map((button) => button.getBoundingClientRect());
        return {
          width: field.width,
          fieldBottom: field.bottom,
          barTop: bar.top,
          barLeft: bar.left,
          barRight: bar.right,
          fieldLeft: field.left,
          fieldRight: field.right,
          toolsLeft: tools.left,
          shellLeft: shell.left,
          shellRight: shell.right,
          buttonTops: buttons.map((box) => box.top),
          buttonRights: buttons.map((box) => box.right),
        };
      });
    const eightLines = "One\nTwo\nThree\nFour\nFive\nSix\nSeven\nEight";
    await textarea.fill(eightLines);
    await expect(textarea).toHaveValue(eightLines);
    await expect(textarea).toHaveCSS("overflow-y", "hidden");
    await expect
      .poll(() =>
        textarea.evaluate(
          (element) => element.scrollHeight <= element.clientHeight,
        ),
      )
      .toBe(true);
    const add = await readLayout();
    expect(add.barTop).toBeGreaterThanOrEqual(add.fieldBottom - 1);
    expect(add.fieldLeft).toBeCloseTo(add.barLeft, 0);
    expect(add.fieldRight).toBeCloseTo(add.barRight, 0);
    expect(add.toolsLeft).toBeGreaterThanOrEqual(add.barLeft);
    expect(add.toolsLeft - add.barLeft).toBeLessThanOrEqual(12);
    expect(Math.min(...add.buttonTops)).toBeGreaterThanOrEqual(
      add.fieldBottom - 1,
    );
    expect(Math.max(...add.buttonRights)).toBeLessThanOrEqual(add.shellRight);
    const height = await textarea.evaluate((element) => element.clientHeight);
    await textarea.fill("One\nTwo\nThree\nFour\nFive\nSix\nSeven\nEight\nNine");
    await expect(textarea).toHaveCSS("overflow-y", "auto");
    expect(await textarea.evaluate((element) => element.clientHeight)).toBe(
      height,
    );
    await textarea.fill("");
    await page.getByRole("button", { name: "More message actions" }).click();
    await page
      .getByRole("menuitem", { name: "Edit message", exact: true })
      .click();
    await textarea.fill(eightLines);
    await expect(textarea).toHaveValue(eightLines);
    const edit = await readLayout();
    expect(edit.width).toBeCloseTo(add.width, 0);
    expect(edit.barTop).toBeGreaterThanOrEqual(edit.fieldBottom - 1);
    expect(Math.min(...edit.buttonTops)).toBeGreaterThanOrEqual(
      edit.fieldBottom - 1,
    );
    expect(Math.max(...edit.buttonRights)).toBeLessThanOrEqual(edit.shellRight);
    await expect(
      page.getByRole("button", { name: "Cancel", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Save", exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath(`composer-edit-${width}.png`),
    });
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
  }
});

test("restores All after filters and positions each filtered current-future boundary", async ({
  page,
  request,
  localApp,
}) => {
  const project = await createProject(request, localApp.url, {
    title: "Filter reading positions",
    accent: "ocean",
  });
  const now = Date.now();
  for (let index = 0; index < 32; index += 1) {
    const kind = index % 2 === 0 ? "File" : "Link";
    const future = index >= 24;
    const response = await request.post(
      `${localApp.url}/api/chats/${project.id}/notes`,
      {
        multipart: {
          body: `${kind} ${future ? "future" : "current"} ${index}. ${"Reading context. ".repeat(20)}${kind === "Link" ? " https://example.com" : ""}`,
          createdAt: String(
            future
              ? now + (index - 23) * 86_400_000
              : now - (24 - index) * 60_000,
          ),
          ...(kind === "File"
            ? {
                files: {
                  name: `context-${index}.txt`,
                  mimeType: "text/plain",
                  buffer: Buffer.from("context"),
                },
              }
            : {}),
        },
      },
    );
    expect(response.ok()).toBe(true);
  }
  await page.goto(localApp.url);
  await page.getByRole("button", { name: `Open ${project.title}` }).click();
  const history = page.locator(".history");
  await expect
    .poll(() => history.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(300);
  await history.evaluate(async (element) => {
    element.scrollTop = 310;
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  });
  const remembered = await history.evaluate((element) => element.scrollTop);
  const assertBoundary = async (kind: string, firstIndex: number) => {
    await expect(page.locator(".message-row")).toHaveCount(16);
    const geometry = () =>
      history.evaluate(
        (element, input) => {
          const rows = [
            ...element.querySelectorAll<HTMLElement>(".message-row"),
          ];
          const rowBox = (text: string) =>
            rows
              .find((row) => row.textContent?.includes(text))!
              .getBoundingClientRect();
          const first = rowBox(`${input.kind} future ${input.firstIndex}.`);
          const second = rowBox(
            `${input.kind} future ${input.firstIndex + 2}.`,
          );
          const current = rowBox(
            `${input.kind} current ${input.firstIndex - 2}.`,
          );
          const viewport = element.getBoundingClientRect();
          return {
            top: element.scrollTop,
            firstTop: first.top,
            firstBottom: first.bottom,
            secondTop: second.top,
            currentBottom: current.bottom,
            viewportTop: viewport.top,
            viewportBottom: viewport.bottom,
          };
        },
        { kind, firstIndex },
      );
    await expect.poll(async () => (await geometry()).top).toBeGreaterThan(300);
    await expect
      .poll(
        async () =>
          (await geometry()).firstTop - (await geometry()).viewportBottom,
      )
      .toBeLessThan(0);
    const placed = await geometry();
    expect(placed.firstBottom).toBeGreaterThan(placed.viewportTop);
    expect(placed.secondTop).toBeGreaterThanOrEqual(placed.viewportBottom - 2);
    expect(placed.currentBottom).toBeGreaterThan(placed.viewportTop);
  };
  await page.getByRole("button", { name: "Files 16", exact: true }).click();
  await assertBoundary("File", 24);
  await history.evaluate((element) => {
    element.scrollTop = 110;
  });
  await page.getByRole("button", { name: "Links 16", exact: true }).click();
  await assertBoundary("Link", 25);
  await history.evaluate(async (element) => {
    element.scrollTop = 140;
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  });
  await page.getByRole("button", { name: "Links 16", exact: true }).click();
  expect(await history.evaluate((element) => element.scrollTop)).toBeCloseTo(
    140,
    0,
  );
  await page.getByRole("button", { name: "All 32", exact: true }).click();
  await expect
    .poll(() => history.evaluate((element) => element.scrollTop))
    .toBeCloseTo(remembered, 0);
});

test("keeps expanded edit controls reachable at 200 percent reflow", async ({
  page,
  request,
  localApp,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium");
  const project = await createProject(request, localApp.url, {
    title: "Expanded composer reflow",
    accent: "ocean",
  });
  await addNote(request, localApp.url, project.id, "Keep editing available");
  await page.goto(localApp.url);
  await page.getByRole("button", { name: `Open ${project.title}` }).click();
  await page.getByRole("button", { name: "More message actions" }).click();
  await page
    .getByRole("menuitem", { name: "Edit message", exact: true })
    .click();
  await page.getByRole("button", { name: /Show sender options/ }).click();
  await page.getByRole("textbox", { name: "Sender name" }).fill("Alex Morgan");
  await page
    .getByRole("button", { name: "Choose timestamp", exact: true })
    .click();
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await page
    .getByRole("button", { name: "Show Markdown assistance", exact: true })
    .click();
  await page.getByLabel("Attach files", { exact: true }).setInputFiles({
    name: "review-notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Keep this file while editing"),
  });
  const field = page.getByRole("textbox", {
    name: "Edit message",
    exact: true,
  });
  await field.fill("One\nTwo\nThree\nFour\nFive\nSix\nSeven\nEight\nNine");
  // 720 × 450 CSS pixels applies the reflow pressure of 1440 × 900 at 200%.
  await page.setViewportSize({ width: 720, height: 450 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const save = page.getByRole("button", { name: "Save", exact: true });
  const cancel = page.getByRole("button", { name: "Cancel", exact: true });
  await expect(save).toBeInViewport({ ratio: 1 });
  await expect(cancel).toBeInViewport({ ratio: 1 });
  const layout = await page.locator(".composer").evaluate((element) => ({
    right: element.getBoundingClientRect().right,
    bottom: element.getBoundingClientRect().bottom,
    width: window.innerWidth,
    height: window.innerHeight,
    documentWidth: document.documentElement.scrollWidth,
    top: element.getBoundingClientRect().top,
    historyBottom: document.querySelector(".history")!.getBoundingClientRect()
      .bottom,
  }));
  expect(layout.historyBottom).toBeLessThanOrEqual(layout.top);
  expect(layout.right).toBeLessThanOrEqual(layout.width);
  expect(layout.bottom).toBeLessThanOrEqual(layout.height);
  expect(layout.documentWidth).toBeLessThanOrEqual(layout.width);
  await field.focus();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Expand composer", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: /Hide sender options/ }),
  ).toBeFocused();
  for (
    let index = 0;
    index < 8 &&
    !(await save.evaluate((element) => element === document.activeElement));
    index += 1
  ) {
    await page.keyboard.press("Tab");
  }
  await expect(save).toBeFocused();
  await expect(save).toBeInViewport({ ratio: 1 });
  expect(
    await save.evaluate((element) =>
      parseFloat(getComputedStyle(element).outlineWidth),
    ),
  ).toBeGreaterThan(0);
  await page.getByRole("button", { name: /Hide sender options/ }).click();
  await page.locator(".composer-content").evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await page.getByRole("button", { name: /Show sender options/ }).click();
  await expect(
    page.getByRole("textbox", { name: "Sender name" }),
  ).toBeInViewport({ ratio: 1 });
  for (const utility of [
    {
      hide: "Hide Markdown assistance",
      show: "Show Markdown assistance",
      selector: ".markdown-tools-strip",
    },
  ]) {
    await page.getByRole("button", { name: utility.hide, exact: true }).click();
    await page.locator(".composer-content").evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await page.getByRole("button", { name: utility.show, exact: true }).click();
    await expect(page.locator(utility.selector)).toBeInViewport({ ratio: 1 });
  }
  await expect(save).toBeInViewport({ ratio: 1 });
  await page.screenshot({
    path: testInfo.outputPath("composer-expanded-200-percent-reflow.png"),
  });
});

test("reveals message actions and time across the hovered row and dismisses them on exit", async ({
  page,
  request,
  localApp,
  isMobile,
}) => {
  test.skip(isMobile, "Exercises a hovering mouse and keyboard.");
  const project = await createProject(request, localApp.url, {
    title: "Message shortcuts",
    accent: "moss",
  });
  await addNote(request, localApp.url, project.id, "A short message");
  const reply = await request.post(
    `${localApp.url}/api/chats/${project.id}/notes`,
    {
      multipart: { body: "A short reply", sender: "Maya" },
    },
  );
  expect(reply.ok()).toBe(true);
  const preferences = await request.patch(`${localApp.url}/api/preferences`, {
    data: { alwaysShowMessageTime: false },
  });
  expect(preferences.ok()).toBe(true);
  await page.goto(localApp.url);
  await page.getByRole("button", { name: "Open Message shortcuts" }).click();
  const row = page.locator(".message-row--own");
  const neighbor = page.locator(".message-row--participant");
  const toolbar = row.locator(".message-actions");
  const time = row.locator("time");
  const labels = row.getByRole("button", { name: "Change labels" });
  const more = row.getByRole("button", { name: "More message actions" });
  // The own message sits on the right, leaving this end of its row empty.
  const hoverBesideMessage = () => row.hover({ position: { x: 2, y: 2 } });

  for (const trigger of [labels, more]) {
    await hoverBesideMessage();
    await expect(toolbar).toHaveCSS("opacity", "1");
    await expect(time).toHaveCSS("opacity", "1");
    await expect(neighbor.locator(".message-actions")).toHaveCSS(
      "opacity",
      "0",
    );
    await expect(neighbor.locator("time")).toHaveCSS("opacity", "0");
    await trigger.click();
    const popup = row.locator(".message-label-popover, .message-more-menu");
    await expect(popup).toBeVisible();
    await hoverBesideMessage();
    await expect(popup).toBeVisible();
    await trigger.hover();
    const buttonBox = (await trigger.boundingBox())!;
    const popupBox = (await popup.boundingBox())!;
    const entryY =
      popupBox.y > buttonBox.y
        ? popupBox.y + 1
        : popupBox.y + popupBox.height - 1;
    // Cross the gap at human pointer speeds before moving to an option.
    const entryX = Math.min(
      popupBox.x + popupBox.width - 1,
      buttonBox.x + buttonBox.width + 30,
    );
    await page.mouse.move(entryX, entryY, { steps: 18 });
    await popup.hover();
    if (trigger === labels) {
      const pin = popup.getByRole("checkbox", { name: "Pin", exact: true });
      await pin.click();
      await expect(pin).toBeChecked();
    }
    // The center of the neighbor's row is clear of its short, left-aligned reply.
    await neighbor.hover();
    await expect(popup).toHaveCount(0);
    await expect(toolbar).toHaveCSS("opacity", "0");
    await expect(time).toHaveCSS("opacity", "0");
    await expect(neighbor.locator(".message-actions")).toHaveCSS(
      "opacity",
      "1",
    );
    await expect(neighbor.locator("time")).toHaveCSS("opacity", "1");
  }

  await more.click();
  await more.click();
  await page.mouse.move(0, 0);
  await expect(toolbar).toHaveCSS("opacity", "0");
  await expect(time).toHaveCSS("opacity", "0");

  await labels.focus();
  await page.keyboard.press("Tab");
  await expect(more).toBeFocused();
  await expect(toolbar).toHaveCSS("opacity", "1");
  await expect(time).toHaveCSS("opacity", "1");
  await page.keyboard.press("Enter");
  await hoverBesideMessage();
  await neighbor.hover();
  await expect(row.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
});

test("keeps bottom message labels above the trigger without scrolling history", async ({
  page,
  localApp,
  request,
}, testInfo) => {
  const project = await createProject(request, localApp.url, {
    title: "Popover placement",
    accent: "coral",
  });
  for (let i = 0; i < 16; i++)
    await addNote(request, localApp.url, project.id, `Message ${i}`);
  await page.goto(localApp.url);
  await page.getByRole("button", { name: "Open Popover placement" }).click();
  const history = page.locator(".history");
  await history.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  const trigger = page.getByRole("button", { name: "Change labels" }).last();
  const before = await history.evaluate((el) => el.scrollTop);
  await trigger.click();
  const popover = page.locator(".message-label-popover");
  await expect(popover).toBeVisible();
  const menuBox = (await popover.boundingBox())!;
  const triggerBox = (await trigger.boundingBox())!;
  const historyBox = (await history.boundingBox())!;
  expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(triggerBox.y);
  expect(menuBox.y).toBeGreaterThanOrEqual(historyBox.y);
  expect(await history.evaluate((el) => el.scrollTop)).toBeCloseTo(before, 0);
  await popover.getByRole("checkbox", { name: "Pin", exact: true }).click();
  await expect(
    popover.getByRole("checkbox", { name: "Pin", exact: true }),
  ).toBeChecked();
  await page.screenshot({ path: testInfo.outputPath("bottom-labels.png") });
  await trigger.press("Escape");
  await expect(popover).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await history.evaluate((el) => {
    el.scrollTop = 0;
  });
  const topTrigger = page
    .getByRole("button", { name: "Change labels" })
    .first();
  // Keyboard activation keeps the popup open when reflow moves it away from the pointer.
  await topTrigger.press("Enter");
  const topMenu = (await popover.boundingBox())!;
  const topButton = (await topTrigger.boundingBox())!;
  expect(topMenu.y).toBeGreaterThanOrEqual(topButton.y + topButton.height);
  await page.setViewportSize({ width: 320, height: 740 });
  await expect
    .poll(async () => (await popover.boundingBox())!.x)
    .toBeGreaterThanOrEqual(0);
  await expect
    .poll(async () => {
      const box = (await popover.boundingBox())!;
      return box.x + box.width;
    })
    .toBeLessThanOrEqual(320);
});

test("keeps Home concise and remembers collapsed groups on reload", async ({
  page,
  localApp,
  request,
}, testInfo) => {
  await createProject(request, localApp.url, {
    title: "Home polish",
    accent: "coral",
  });
  await page.goto(localApp.url);
  if (testInfo.project.name === "desktop-chromium") {
    await expect(
      page.getByRole("heading", { name: "Choose a project to continue." }),
    ).toBeVisible();
    await expect(
      page.getByText("Select a project from the list or start new thread."),
    ).toHaveCount(0);
    const hero = (await page.locator(".home-hero").boundingBox())!;
    const heading = (await page.locator(".home-hero h1").boundingBox())!;
    expect(
      Math.abs(heading.y + heading.height / 2 - hero.y - hero.height / 2),
    ).toBeLessThan(1);
    const word = page.locator(".home-project-word");
    const wordBox = (await word.boundingBox())!;
    const decoration = (await word.locator(".empty-thread").boundingBox())!;
    expect(decoration.x + 18).toBeGreaterThan(wordBox.x);
    expect(decoration.x + 18).toBeLessThan(wordBox.x + wordBox.width);
  } else {
    // Mobile keeps the hero hidden and puts utilities beneath the project list.
    await page
      .getByRole("heading", { name: "App updates" })
      .scrollIntoViewIfNeeded();
    await expect(
      page.getByRole("heading", { name: "App updates" }),
    ).toBeVisible();
  }
  for (const text of [
    "Projects ready",
    "Get the latest improvements to threadstr.",
    "In-app reporting is on the way.",
  ])
    await expect(page.getByText(text, { exact: true })).toHaveCount(0);
  for (const name of ["User guide ↗", "Installation guide ↗"])
    await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);
  await page.screenshot({
    path: testInfo.outputPath("home-polish.png"),
    fullPage: true,
  });
  for (const name of ["Pinned", "Projects", "Archive", "Examples"])
    await page.getByRole("button", { name, exact: true }).click();
  await page.reload();
  for (const name of ["Pinned", "Projects", "Archive", "Examples"])
    await expect(
      page.getByRole("button", { name, exact: true }),
    ).toHaveAttribute("aria-expanded", "false");
});
