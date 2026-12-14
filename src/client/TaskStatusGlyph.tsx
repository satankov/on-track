const paths = {
  todo: null,
  in_progress: (
    <path d="M12 3a9 9 0 0 0 0 18Z" fill="currentColor" stroke="none" />
  ),
  // Cut the check out of the disk so its ink always matches the surface behind it.
  done: (
    <path
      fill="currentColor"
      fillRule="evenodd"
      stroke="none"
      d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z M6.4 12.6l3.4 3.4a1.1 1.1 0 0 0 1.6 0l6.2-6.5a1.1 1.1 0 0 0-1.6-1.5l-5.4 5.7-2.6-2.6a1.1 1.1 0 0 0-1.6 1.5Z"
    />
  ),
  clear: <path d="m6.5 6.5 11 11m0-11-11 11" />,
  tasks: (
    <path d="m3.5 7.5 1.8 1.8L9 5.5M12 8h8.5m-17 8 1.8 1.8L9 14m3 2.5h8.5" />
  ),
};

export function TaskStatusGlyph({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      className="task-status-glyph"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      {(name === "todo" || name === "in_progress" || name === "done") && (
        <circle cx="12" cy="12" r="9" />
      )}
      {paths[name]}
    </svg>
  );
}
