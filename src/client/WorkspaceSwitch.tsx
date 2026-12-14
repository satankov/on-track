import type { CSSProperties, KeyboardEvent, ReactNode } from "react";

export type WorkspaceDestination = "dashboard" | "projects" | "settings";

const destinations = [
  ["dashboard", "Dashboard"],
  ["projects", "Chats"],
  ["settings", "Settings"],
] as const;

function moveFocus(event: KeyboardEvent<HTMLElement>) {
  const buttons = [...event.currentTarget.querySelectorAll("button")];
  const index = buttons.indexOf(event.target as HTMLButtonElement);
  if (index < 0) return;
  let next: number;
  switch (event.key) {
    case "ArrowLeft":
      next = (index + buttons.length - 1) % buttons.length;
      break;
    case "ArrowRight":
      next = (index + 1) % buttons.length;
      break;
    case "Home":
      next = 0;
      break;
    case "End":
      next = buttons.length - 1;
      break;
    default:
      return;
  }
  event.preventDefault();
  buttons[next]?.focus();
}

export function WorkspaceSwitch({
  current,
  onNavigate,
  disabled,
  settingsIcon,
}: {
  current: WorkspaceDestination;
  onNavigate: (next: WorkspaceDestination) => void;
  disabled: boolean;
  settingsIcon: ReactNode;
}) {
  return (
    <nav
      className="workspace-switch"
      aria-label="Workspaces"
      onKeyDown={moveFocus}
    >
      <div
        className="workspace-switch-track"
        style={
          {
            "--destination-index": destinations.findIndex(
              ([id]) => id === current,
            ),
          } as CSSProperties
        }
      >
        <span aria-hidden="true" className="workspace-switch-thumb" />
        {destinations.map(([id, name]) => (
          <button
            type="button"
            key={id}
            className={
              id === "settings"
                ? "workspace-destination settings-icon-button"
                : "workspace-destination"
            }
            aria-label={name}
            title={name}
            aria-current={current === id ? "page" : undefined}
            disabled={disabled}
            onClick={() => onNavigate(id)}
          >
            {id === "settings" ? (
              settingsIcon
            ) : (
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                {id === "dashboard" ? (
                  <>
                    <rect x="2.6" y="3.5" width="18.8" height="17" rx="5.2" />
                    <path d="M7.4 8.4v5.3m4.6-5.3v7.4m4.6-7.4v3.3" />
                  </>
                ) : (
                  <>
                    <path d="M17.7 10.1c0 3.7-3.2 6.6-7.3 6.6-1.1 0-2.2-.2-3.1-.6l-2.7.8c-.4.1-.7-.3-.6-.7l.8-2.1a6.1 6.1 0 0 1-1.6-4c0-3.7 3.2-6.7 7.2-6.7s7.3 3 7.3 6.7Z" />
                    <path d="M19.2 9.6c1.2 1.1 1.9 2.5 1.9 4.1 0 1.4-.5 2.7-1.4 3.7l.6 1.9c.1.4-.2.7-.6.6l-2.3-.7a7.8 7.8 0 0 1-7.1-.8" />
                  </>
                )}
              </svg>
            )}
          </button>
        ))}
      </div>
    </nav>
  );
}
