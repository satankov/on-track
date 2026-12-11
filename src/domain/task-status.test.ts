import { describe, expect, it } from "vitest";
import { taskStatusOf } from "./task-status.js";

describe("task status compatibility", () => {
  it("uses the saved status even when a legacy marker is also present", () => {
    expect(taskStatusOf({ taskStatus: "done", labels: ["todo"] })).toBe("done");
    expect(taskStatusOf({ taskStatus: null, labels: ["todo"] })).toBeNull();
  });

  it("recognizes the built-in Todo marker on older messages", () => {
    expect(taskStatusOf({ labels: ["attention", "todo"] })).toBe("todo");
    expect(taskStatusOf({ labels: ["To do", "custom-done"] })).toBeNull();
  });

  it("treats an older message without label metadata as ordinary", () => {
    expect(taskStatusOf({})).toBeNull();
  });
});
