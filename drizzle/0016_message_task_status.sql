ALTER TABLE notes ADD COLUMN task_status text CONSTRAINT notes_task_status_allowed
  CHECK (task_status IS NULL OR task_status IN ('todo', 'in_progress', 'done'));
--> statement-breakpoint
UPDATE notes SET task_status = 'todo'
WHERE (id, chat_id) IN (SELECT note_id, chat_id FROM note_labels WHERE label = 'todo');
--> statement-breakpoint
DELETE FROM note_labels WHERE label = 'todo' AND EXISTS (
  SELECT 1 FROM notes WHERE notes.id = note_labels.note_id
  AND notes.chat_id = note_labels.chat_id AND notes.task_status = 'todo'
);
--> statement-breakpoint
CREATE TABLE __new_note_labels (
  note_id text NOT NULL,
  chat_id text NOT NULL,
  label text NOT NULL,
  PRIMARY KEY(note_id, label),
  FOREIGN KEY(note_id, chat_id) REFERENCES notes(id, chat_id) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY(chat_id, label) REFERENCES project_labels(chat_id, id) ON UPDATE no action ON DELETE cascade,
  CONSTRAINT note_labels_descriptive_only CHECK (label <> 'todo')
);
--> statement-breakpoint
INSERT INTO __new_note_labels(note_id, chat_id, label) SELECT note_id, chat_id, label FROM note_labels;
--> statement-breakpoint
DROP TABLE note_labels;
--> statement-breakpoint
ALTER TABLE __new_note_labels RENAME TO note_labels;
--> statement-breakpoint
UPDATE app_metadata SET schema_version = 16 WHERE id = 1;
