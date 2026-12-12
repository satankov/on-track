import { useCallback, useEffect, useRef, useState } from "react";
import type { DashboardTask } from "../domain/types.js";
import type { TaskStatus } from "../domain/task-status.js";
import type { ApiClient } from "./api.js";

// Tabs exchange an invalidation only. The local API remains the source of truth.
export const WORKSPACE_REFRESH = "threadstr:workspace-change";

export function useDashboardTasks(
  api: Pick<ApiClient, "listDashboardTasks">,
  visible: boolean,
) {
  const [tasks, setTasks] = useState<DashboardTask[]>([]);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const active = useRef(false);
  const generation = useRef(0);
  const channel = useRef<BroadcastChannel | null>(null);

  const refresh = useCallback(async () => {
    if (!active.current) return;
    const request = ++generation.current;
    try {
      const snapshot = await api.listDashboardTasks();
      if (request === generation.current) {
        setTasks(snapshot);
        setError("");
        setReady(true);
      }
    } catch {
      if (request === generation.current)
        setError("Tasks could not be loaded. Retry to refresh the dashboard.");
    }
  }, [api]);

  useEffect(() => {
    const lifetime = generation;
    let subscribed = true;
    active.current = visible;
    if (visible)
      void Promise.resolve().then(() => {
        if (subscribed) return refresh();
      });
    window.addEventListener("focus", refresh);
    window.addEventListener(WORKSPACE_REFRESH, refresh);
    return () => {
      subscribed = false;
      active.current = false;
      lifetime.current++;
      window.removeEventListener("focus", refresh);
      window.removeEventListener(WORKSPACE_REFRESH, refresh);
    };
  }, [visible, refresh]);

  useEffect(() => {
    if (!window.BroadcastChannel) return;
    const connection = new BroadcastChannel("threadstr-workspace");
    channel.current = connection;
    connection.onmessage = ({ data }) => {
      if (data === "changed")
        window.dispatchEvent(new Event(WORKSPACE_REFRESH));
    };
    return () => {
      channel.current = null;
      connection.close();
    };
  }, []);

  function invalidate() {
    channel.current?.postMessage("changed");
    void refresh();
  }

  function commitStatus(id: string, status: TaskStatus | null) {
    generation.current++;
    setTasks((current) =>
      status
        ? current.map((task) =>
            task.id === id ? { ...task, taskStatus: status } : task,
          )
        : current.filter((task) => task.id !== id),
    );
  }

  function reset() {
    generation.current++;
    setTasks([]);
    setError("");
    setReady(false);
  }

  return {
    tasks,
    loading: !ready && !error,
    error,
    refresh,
    invalidate,
    commitStatus,
    reset,
  };
}
