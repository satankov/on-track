// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { DashboardTask } from "../domain/types.js";
import { useDashboardTasks } from "./useDashboardTasks.js";

const task: DashboardTask = {
  id: "van",
  chatId: "main",
  projectId: "main",
  body: "Return the van",
  createdAt: 1,
  taskStatus: "done",
  firstFilename: null,
  fileCount: 0,
  attention: false,
};

it("discards an earlier dashboard read after leaving and reopening, and recovers from a failed refresh", async () => {
  let deliverFirst!: (rows: DashboardTask[]) => void;
  const first = new Promise<DashboardTask[]>((resolve) => {
    deliverFirst = resolve;
  });
  const api = {
    listDashboardTasks: vi
      .fn()
      .mockReturnValueOnce(first)
      .mockResolvedValueOnce([task])
      .mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValue([]),
  };
  const { result, rerender } = renderHook(
    ({ visible }) => useDashboardTasks(api, visible),
    { initialProps: { visible: true } },
  );
  await waitFor(() => expect(api.listDashboardTasks).toHaveBeenCalledTimes(1));
  rerender({ visible: false });
  rerender({ visible: true });
  await waitFor(() => expect(result.current.tasks).toEqual([task]));
  await act(async () => deliverFirst([]));
  expect(result.current.tasks).toEqual([task]);
  await act(async () => result.current.refresh());
  expect(result.current.error).toContain("Retry");
  expect(result.current.tasks).toEqual([task]);
  await act(async () => result.current.refresh());
  expect(result.current.error).toBe("");
  expect(result.current.tasks).toEqual([]);
});
