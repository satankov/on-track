/** Display copy is independent of schema-9 canonical built-in names. */
export function labelDisplayName(label: { id?: string; name: string }): string {
  if (label.id === "todo") return "Task status";
  return label.id === "open-question" ? "Question" : label.name;
}
