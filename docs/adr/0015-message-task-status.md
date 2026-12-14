# ADR-0015 · One current task status per message

Accepted for v0.3.0 and implemented in `1f44a29`.

## Decision

A message owns one optional status. Schema 16 stores `todo`, `in_progress`,
`done` or NULL in `notes.task_status`. Choosing a status replaces the current
value. Clearing it returns the message to ordinary conversation. Descriptive
labels and Markdown checkboxes remain independent.

Three ordinary labels would allow contradictory states on one message. Nesting
them would still require exclusivity and would add a level to the catalog.
Keeping progress on the source message preserves the flat hierarchy and all
five custom-label slots. A filter can select several statuses because it searches
across messages. Those statuses match any selected state, then intersect with
the other active filters.

The desktop dashboard groups these same messages by status. Its cards use the
message ID to open the current owner after a move. Both the board and Chats send
the expected prior status when editing, so a stale card cannot overwrite an
intervening change. [Desktop dashboard](../plans/0042-desktop-task-dashboard.md)

## Availability and compatibility

The existing project-label definition with ID `todo` controls new assignments in
each conversation. Both an independent subthread and a continuation copy this
setting from the root at creation. Turning it off later hides that conversation’s
Tasks filter and clears its selected statuses. Existing tasks can still be
finished, reopened or cleared. [Subthread ownership](0014-flat-project-subthreads.md)

The migration converts legacy built-in Todo assignments and prevents new
`note_labels` rows with that ID. Reads expose a legacy Todo marker for tracked
messages. An older client can clear To do, but a request to clear In progress
or Done conflicts. This keeps one stored value while an older tab is open.
Format-1 backups carry the status with the owning note. Downgrading to v0.2.2
requires a pre-upgrade backup. [Migration](../../drizzle/0016_message_task_status.sql) ·
[Compatibility](../compatibility.md)
