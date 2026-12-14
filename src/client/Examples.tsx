import { useEffect, useState } from "react";
import type { ApiClient } from "./api.js";
import { WORKSPACE_REFRESH } from "./useDashboardTasks.js";
import type { ExampleSummary } from "../domain/examples.js";
export function ExamplesSection({
  examples,
  collapsed,
  onToggle,
  onSelect,
  activeSlug,
  disabled,
  error,
  onRetry,
}: {
  examples: ExampleSummary[];
  collapsed: boolean;
  onToggle: () => void;
  onSelect: (slug: string) => void;
  activeSlug?: string;
  disabled: boolean;
  error: string;
  onRetry: () => void;
}) {
  return (
    <section className="project-section" aria-labelledby="rail-Examples">
      <button
        className="rail-section-label"
        type="button"
        aria-label="Examples"
        aria-expanded={!collapsed}
        aria-controls="rail-items-Examples"
        onClick={onToggle}
      >
        <span className="rail-section-title" id="rail-Examples">
          Examples
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
      </button>
      <div id="rail-items-Examples" hidden={collapsed}>
        {error ? (
          <p className="examples-load-error" role="alert">
            {error}{" "}
            <button
              className="button button-quiet"
              disabled={disabled}
              onClick={onRetry}
            >
              Retry examples
            </button>
          </p>
        ) : (
          <ul className="project-items">
            {examples.map((example) => (
              <li
                className={`project-row ${activeSlug === example.slug ? "project-row--active" : ""}`}
                data-accent={example.accent}
                key={example.slug}
              >
                <button
                  type="button"
                  className={`project-item ${activeSlug === example.slug ? "project-item--active" : ""}`}
                  aria-current={
                    activeSlug === example.slug ? "page" : undefined
                  }
                  aria-label={`Open example ${example.title}`}
                  data-example-slug={example.slug}
                  disabled={disabled}
                  onClick={() => onSelect(example.slug)}
                >
                  <span className="project-item-copy">
                    <strong>{example.title}</strong>
                    <small>{example.description}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

type FileSettingProps = {
  api: Pick<ApiClient, "getAttachmentRestriction" | "setAttachmentRestriction">;
  onPolicyChange: () => void;
};

function AttachmentRestriction({ api, onPolicyChange }: FileSettingProps) {
  const [restricted, setRestricted] = useState<boolean>();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<"load" | boolean>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (pending) return;
    let request = 0;
    function refresh() {
      const current = ++request;
      void api
        .getAttachmentRestriction()
        .then((value) => {
          if (current !== request) return;
          setRestricted(value.restricted);
          setFailure((previous) =>
            previous === "load" || previous === value.restricted
              ? undefined
              : previous,
          );
        })
        .catch(() => {
          if (current === request) setFailure("load");
        });
    }
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener(WORKSPACE_REFRESH, refresh);
    return () => {
      request++;
      window.removeEventListener("focus", refresh);
      window.removeEventListener(WORKSPACE_REFRESH, refresh);
    };
  }, [api, pending, retry]);

  async function save(next: boolean) {
    setPending(true);
    setFailure(undefined);
    try {
      const result = await api.setAttachmentRestriction(next);
      setRestricted(result.restricted);
      onPolicyChange();
    } catch {
      setFailure(next);
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <div className="general-preferences">
        <label className="examples-preference">
          <strong>Restrict opening by file type</strong>
          <input
            type="checkbox"
            checked={restricted ?? true}
            disabled={restricted === undefined || pending || failure === "load"}
            aria-describedby="attachment-opening-help"
            onChange={(event) => void save(event.target.checked)}
          />
        </label>
      </div>
      <p className="field-help" id="attachment-opening-help">
        Turn this off to open more file types after a warning each time. Files
        can run code, including files from backups. Known executables and
        scripts stay blocked.
      </p>
      {failure !== undefined && (
        <p role="alert" className="field-help">
          {failure === "load"
            ? "The file setting could not be loaded."
            : "The file setting could not be saved."}{" "}
          <button
            type="button"
            className="button button-quiet"
            onClick={() =>
              failure === "load" ? setRetry((n) => n + 1) : void save(failure)
            }
          >
            Retry
          </button>
        </p>
      )}
    </>
  );
}

export function GeneralSettingsWorkspace({
  api,
  onPolicyChange,
  showExamples,
  alwaysShowMessageTime,
  onMessageTimeChange,
  onChange,
  warning,
}: {
  showExamples: boolean;
  alwaysShowMessageTime: boolean;
  onMessageTimeChange: (show: boolean) => void;
  onChange: (show: boolean) => void;
  warning: string;
} & FileSettingProps) {
  return (
    <main className="workspace settings-workspace">
      <header className="settings-workspace-header">
        <h1>General</h1>
      </header>
      <section
        className="settings-panel general-settings-panel"
        aria-label="Workspace"
      >
        <div className="general-preferences">
          <label className="examples-preference">
            <strong>Show examples</strong>
            <input
              type="checkbox"
              checked={showExamples}
              onChange={(e) => onChange(e.target.checked)}
              aria-describedby="examples-preference-description"
            />
          </label>
          <label className="examples-preference">
            <strong>Always show message time</strong>
            <input
              type="checkbox"
              checked={alwaysShowMessageTime}
              onChange={(event) => onMessageTimeChange(event.target.checked)}
              aria-describedby="message-time-description"
            />
          </label>
        </div>
        <p id="examples-preference-description" className="field-help">
          Examples appear as read-only projects in the sidebar.
        </p>
        <p id="message-time-description" className="field-help">
          When message times are hidden, hover over, focus, or tap a message to
          see its time.
        </p>
        <AttachmentRestriction api={api} onPolicyChange={onPolicyChange} />
        {warning && <p role="status">{warning}</p>}
      </section>
    </main>
  );
}
