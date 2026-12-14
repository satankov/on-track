import type { HistoryCursor } from "./workspace-search.js";
import type { TaskStatus } from "./task-status.js";
import type { ProjectLabel } from "./labels.js";
import type { Accent, ConfigurableLabel, Label } from "./validation.js";

export interface Chat {
  /** Null for Main; children always reference a root project. */
  projectId?: string | null;
  /** Present for continued subthreads even when their source is deleted. */
  origin?: {
    sourceChatId: string | null;
    sourceNoteId: string | null;
    /** Retained history anchor; null for already-deleted legacy sources. */
    sourceNoteCreatedAt?: number | null;
    sourceNotePositionId?: string | null;
  } | null;
  labelDefinitions?: ProjectLabel[];
  labelConfigurationRevision?: number;
  id: string;
  title: string;
  accent: Accent;
  enabledLabels: ConfigurableLabel[];
  collapseLongMessages: boolean;
  createdAt: number;
  updatedAt: number;
  archivedAt: number | null;
  pinnedAt: number | null;
  manualAlert: boolean;
  latestAttentionAt: number | null;
  nextAttentionAt: number | null;
}

export interface ProjectArchiveState {
  archivedAt: number | null;
  pinnedAt: number | null;
}

export interface ProjectPinState {
  pinnedAt: number | null;
}

export interface Note {
  id: string;
  chatId: string;
  body: string;
  sender: string | null;
  createdAt: number;
  labels: Label[];
  /** Older clients and historical example records can omit this field. */
  taskStatus?: TaskStatus | null;
  /** Message-owned custom labels retained when a destination has no exact definition. */
  labelSnapshots?: ProjectLabel[];
  attachments?: NoteAttachment[];
}

export interface ChatDetail extends Chat {
  window?: {
    earlier: boolean;
    later: boolean;
    first?: HistoryCursor;
    last?: HistoryCursor;
  };
  notes: Note[];
}

/** A saved message projected for the board. projectId is the root, including for Main. */
export interface DashboardTask {
  id: string;
  chatId: string;
  projectId: string;
  /** A bounded excerpt of the original message. */
  body: string;
  createdAt: number;
  taskStatus: TaskStatus;
  attention: boolean;
  firstFilename: string | null;
  fileCount: number;
}

export interface NoteAttachment {
  id: string;
  noteId: string;
  filename: string;
  mediaType: string;
  byteSize: number;
  modifiedAt: number;
  createdAt: number;
  status: "available" | "missing" | "unreadable" | "unsafe";
  actions?: {
    open:
      | "available"
      | "blocked"
      | "restricted"
      | "confirm"
      | "unavailable"
      | "unsupported";
    revision?: string;
    reveal: "available" | "unavailable" | "unsupported";
  };
}

export interface StoredNoteAttachment extends Omit<NoteAttachment, "actions"> {
  storagePath: string;
}
