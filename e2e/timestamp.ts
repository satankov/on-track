import type { Page } from "@playwright/test";
import { expect } from "./fixtures.js";

export async function chooseTimestamp(page: Page, value: string) {
  const target = new Date(value);
  const picker = page.getByRole("dialog", { name: "Choose timestamp" });
  const opened = new Date(
    await picker.locator(".month-bar strong").innerText(),
  );
  const distance =
    (target.getFullYear() - opened.getFullYear()) * 12 +
    target.getMonth() -
    opened.getMonth();
  const step = picker.getByRole("button", {
    name: distance < 0 ? "Previous month" : "Next month",
  });
  for (let i = 0; i < Math.abs(distance); i++) await step.click();
  await picker
    .getByRole("button", {
      name: target.toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
        day: "numeric",
      }),
      exact: true,
    })
    .click();
  await picker
    .getByLabel("Message time", { exact: true })
    .fill(value.slice(11));
  await picker.getByRole("button", { name: "Apply" }).click();
  await expect(picker).toBeHidden();
  await expect(
    page.getByRole("button", { name: /Change timestamp/ }),
  ).toBeFocused();
}
