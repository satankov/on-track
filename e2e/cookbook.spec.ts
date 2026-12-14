import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";
import { MARKDOWN_TOOLS } from "../src/client/markdown-assistance.js";

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium");
  await page.goto(
    pathToFileURL(resolve("branding/threadstr/ui/index.html")).href +
      "#messages",
  );
});

test("the offline cookbook demonstrates every Markdown tool and a resizable draft", async ({
  page,
}) => {
  const editor = page.getByLabel("Demo message");
  const format = page.getByRole("group", { name: "Markdown assistance" });
  const tools = format.getByRole("button");
  await expect(tools).toHaveCount(MARKDOWN_TOOLS.length);
  for (const [i, tool] of MARKDOWN_TOOLS.entries()) {
    const button = tools.nth(i);
    await expect(button).toHaveAccessibleName(new RegExp("^" + tool.label));
    await button.hover();
    await expect(format.locator("strong")).toHaveText(tool.label);
    await expect(format.locator("code")).toHaveText(tool.syntax);
  }
  await format.getByRole("button", { name: "Inline code" }).click();
  await page.keyboard.type("draft");
  await expect(editor).toHaveValue("`draft`");
  await page.getByRole("button", { name: "Expand composer" }).click();
  await expect(editor).toHaveCSS("height", "312px");
  await expect(
    page.getByRole("button", { name: "Collapse composer" }).locator("svg"),
  ).toHaveCSS("width", "16px");
  await editor.press("Escape");
  await expect(format).toBeHidden();
  await expect(editor).toHaveValue("`draft`");
});

test("the cookbook lets the reader choose, cancel and clear a message timestamp", async ({
  page,
}) => {
  const choose = page.getByRole("button", { name: "Choose timestamp" });
  await choose.click();
  const panel = page.getByRole("dialog", { name: "Choose timestamp" });
  await expect(panel).toBeInViewport({ ratio: 1 });
  await expect(panel.locator(".weekday")).toHaveText([
    "Mo",
    "Tu",
    "We",
    "Th",
    "Fr",
    "Sa",
    "Su",
  ]);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await panel.getByLabel("Message time").fill("13:45");
  await panel.getByRole("button", { name: "Apply" }).click();
  const active = page.getByRole("button", { name: /Change timestamp/ });
  await expect(active).toContainText("13:45");
  await active.click();
  await panel.getByLabel("Message time").fill("17:00");
  await page.keyboard.press("Escape");
  await expect(active).toContainText("13:45");
  await page.getByRole("button", { name: "Clear timestamp" }).click();
  await expect(choose).toBeFocused();
  await choose.click();
  await expect(panel).toBeVisible();
  await choose.click();
  await expect(panel).toBeHidden();
});

test("the cookbook previews the blocked notice and the per-file confirmation without opening files", async ({
  page,
}) => {
  const open = page.getByRole("button", { name: "Open itinerary.json" });
  await expect(open).toBeDisabled();
  await expect(open).toHaveAccessibleDescription(/Settings → General/);
  const setting = page.getByRole("checkbox", {
    name: "Restrict opening by file type",
  });
  await setting.uncheck();
  await open.click();
  const confirm = page.getByRole("dialog", { name: "Open this file?" });
  await expect(confirm.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(confirm).toBeHidden();
  await setting.check();
  await expect(open).toBeDisabled();
});
