import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type KeyboardEvent,
} from "react";
import type { Chat } from "../domain/types.js";
import {
  indexable,
  type DateRange,
  type SearchPage,
  type HistoryCursor,
} from "../domain/workspace-search.js";
import { normalize, parseSearchQuery } from "../domain/search-query.js";
import type { ApiClient } from "./api.js";
import { HighlightText } from "./HighlightText.js";
import { SearchIcon } from "./ProjectSearch.js";
import { XIcon } from "./XIcon.js";
import { DateFilter } from "./DateFilter.js";

export interface LookupProps {
  api: Pick<ApiClient, "searchMessages" | "matchingChats">;
  range?: DateRange;
  onRange: (next?: DateRange) => void;
  onOpen: (chatId: string, noteId?: string) => void;
}
type Props = LookupProps & {
  chats: Chat[];
  activeId?: string;
  disabled: boolean;
  visible: boolean;
  children: (matches?: Set<string>, results?: ReactNode) => ReactNode;
};

export function WorkspaceSearch({
  api,
  chats,
  activeId,
  disabled,
  visible,
  range,
  onRange,
  onOpen,
  children,
}: Props) {
  const [input, setInput] = useState("");
  const [composing, setComposing] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const [retry, setRetry] = useState(0);
  const [membership, setMembership] = useState<{
    range: DateRange;
    matches?: Set<string>;
  }>();
  const [selected, setSelected] = useState<{ chatId: string; id?: string }>();
  useEffect(() => {
    if (!range || !visible) return;
    const controller = new AbortController();
    api
      .matchingChats(range, controller.signal)
      .then((ids) => {
        if (!controller.signal.aborted)
          setMembership({ range, matches: new Set(ids) });
      })
      .catch(() => {
        if (!controller.signal.aborted) setMembership({ range });
      });
    return () => controller.abort();
  }, [api, range, chats, retry, visible]);
  const query = parseSearchQuery(input);
  const clear = () => {
    setInput("");
    setSelected(undefined);
    field.current?.focus();
  };
  const change = (next?: DateRange) => {
    setSelected(undefined);
    onRange(next);
  };
  const begin = (event: KeyboardEvent<HTMLInputElement>) => {
    if (composing || event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && input) {
      event.preventDefault();
      event.stopPropagation();
      clear();
    } else if (
      (event.key === "ArrowDown" || event.key === "Enter") &&
      query.key
    ) {
      const first = document.querySelector<HTMLButtonElement>(
        "#workspace-project-list :is(.title-hit,.message-hit):enabled",
      );
      if (first) {
        event.preventDefault();
        if (event.key === "Enter") first.click();
        else first.focus();
      }
    }
  };
  const matches =
    range && range === membership?.range ? membership.matches : undefined;
  let results: ReactNode;
  if (range && !matches)
    results =
      membership?.range === range ? (
        <div className="match-note">
          <p role="alert">Couldn’t load chats for these dates.</p>
          <button
            type="button"
            className="button button-quiet"
            onClick={() => {
              setMembership(undefined);
              setRetry((value) => value + 1);
            }}
          >
            Retry
          </button>
        </div>
      ) : (
        <p className="match-note" role="status">
          Filtering chats…
        </p>
      );
  else if (query.error)
    results = (
      <p role="alert" className="match-note error">
        {query.error}
      </p>
    );
  else if (query.key && !composing)
    results = (
      <Matches
        key={JSON.stringify([query.key, range])}
        api={api}
        chats={chats}
        matches={matches}
        range={range}
        input={input}
        activeId={activeId}
        disabled={disabled}
        current={selected?.chatId === activeId ? selected?.id : undefined}
        clear={clear}
        pick={(chatId, id) => {
          setSelected({ chatId, id });
          onOpen(chatId, id);
        }}
      />
    );
  else if (matches && !matches.size)
    results = (
      <div className="match-note no-days" role="status">
        <strong>No chats in this range</strong>
        <p>Choose different dates or clear the filter.</p>
      </div>
    );
  return (
    <>
      {visible && (
        <DateFilter range={range} onChange={change} disabled={disabled}>
          <div
            className="project-search-field global-search"
            role="search"
            aria-label="All projects"
          >
            <SearchIcon />
            <input
              ref={field}
              type="search"
              aria-label="Search all projects"
              placeholder="Search all projects"
              autoComplete="off"
              spellCheck={false}
              value={input}
              onChange={(event) => {
                setInput(event.target.value);
                setSelected(undefined);
              }}
              onKeyDown={begin}
              onCompositionStart={() => setComposing(true)}
              onCompositionEnd={() => setComposing(false)}
            />
            {input && (
              <button
                type="button"
                className="project-search-clear"
                aria-label="Clear global search"
                title="Clear global search"
                onClick={clear}
              >
                <XIcon />
              </button>
            )}
          </div>
        </DateFilter>
      )}
      {visible ? children(matches, results) : children()}
    </>
  );
}

const humanDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});
function Matches({
  api,
  chats,
  range,
  matches,
  activeId,
  disabled,
  input,
  current,
  clear,
  pick,
}: Pick<Props, "api" | "chats" | "range" | "activeId" | "disabled"> & {
  matches?: Set<string>;
  input: string;
  current?: string;
  clear: () => void;
  pick: LookupProps["onOpen"];
}) {
  const { terms } = parseSearchQuery(input);
  const short = !terms.some(indexable);
  const [continuation, setMore] = useState<{
    cursor: HistoryCursor;
    chats: Chat[];
  }>();
  const more = continuation?.chats === chats ? continuation.cursor : undefined;
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<{
    page?: SearchPage;
    error?: boolean;
    loading?: boolean;
    indexed?: number;
  }>({});
  useEffect(() => {
    if (short) return;
    const controller = new AbortController();
    const signal = controller.signal;
    async function load() {
      try {
        const result = await api.searchMessages(
          { query: input, range, before: more },
          signal,
        );
        if (signal.aborted) return;
        if (result.indexing) {
          setState((previous) => ({
            ...previous,
            loading: true,
            indexed: result.indexed,
          }));
          timer = window.setTimeout(load, result.indexed ? 24 : 80);
          return;
        }
        setState((previous) => {
          if (!more || !previous.page) return { page: result };
          const byId = new Map(
            [...previous.page.hits, ...result.hits].map((hit) => [hit.id, hit]),
          );
          return { page: { ...result, hits: [...byId.values()] } };
        });
      } catch {
        if (!signal.aborted)
          setState((previous) => ({ page: previous.page, error: true }));
      }
    }
    let timer = window.setTimeout(load, more ? 0 : 150);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [api, chats, short, input, range, more, retry]);

  const byId = new Map(chats.map((chat) => [chat.id, chat]));
  const parent = (c: Chat) => (c.projectId ? byId.get(c.projectId) : undefined);
  const section = (c: Chat) =>
    c.archivedAt != null || parent(c)?.archivedAt != null
      ? "Archive"
      : c.pinnedAt != null || parent(c)?.pinnedAt != null
        ? "Pinned"
        : "Projects";
  const path = (c: Chat) =>
    parent(c) ? parent(c)?.title + " / " + c.title : c.title;
  const title = (c: Chat, highlight = false) => {
    const root = parent(c);
    const name = (
      <HighlightText text={c.title} terms={highlight ? terms : []} />
    );
    return root ? (
      <strong className="result-path">
        <span className="result-parent">
          <HighlightText text={root.title} terms={highlight ? terms : []} />
        </span>
        <span className="result-slash"> / </span>
        <span className="result-child">{name}</span>
      </strong>
    ) : (
      <strong>{name}</strong>
    );
  };
  const titles = chats.filter(
    (c) =>
      (!matches || matches.has(c.id)) &&
      terms.every((term) => normalize(path(c)).includes(term)),
  );
  const { page, error, loading } = state;
  const hits = page?.hits.filter((hit) => byId.has(hit.chatId)) ?? [];
  const empty = !titles.length && !hits.length;
  function navigate(event: KeyboardEvent<HTMLElement>) {
    const list = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>(
        ".title-hit,.message-hit",
      ),
    );
    if (event.key === "Escape") {
      event.preventDefault();
      clear();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const position = list.indexOf(event.target as HTMLButtonElement);
    if (position < 0) return;
    event.preventDefault();
    if (position === 0 && event.key === "ArrowUp")
      document.querySelector<HTMLInputElement>(".global-search input")?.focus();
    else list[position + (event.key === "ArrowDown" ? 1 : -1)]?.focus();
  }
  return (
    <div onKeyDown={navigate}>
      {["Pinned", "Projects", "Archive"].map((group) => {
        const rows = titles.filter((chat) => section(chat) === group);
        return rows.length ? (
          <section key={group} className="project-section">
            <h2 className="rail-section-label">{group}</h2>
            <ul className="project-items">
              {rows.map((chat) => (
                <li
                  key={chat.id}
                  className={
                    "project-row" +
                    (activeId === chat.id ? " project-row--active" : "")
                  }
                >
                  <button
                    type="button"
                    className="project-item title-hit"
                    disabled={disabled}
                    title={path(chat)}
                    aria-label={"Open " + path(chat)}
                    onClick={() => pick(chat.id)}
                  >
                    <span className="project-item-copy">
                      {title(chat, true)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null;
      })}
      <section className="project-section" aria-label="Matching messages">
        <h2 className="rail-section-label">Messages</h2>
        {short ? (
          <p className="match-note">
            Enter a word with at least 3 characters to search messages.
          </p>
        ) : (
          <>
            {!!hits.length && (
              <ul className="project-items">
                {hits.map((hit) => {
                  const chat = byId.get(hit.chatId)!;
                  const sender = hit.sender ?? "You";
                  const time = new Date(hit.createdAt);
                  const validTime = Number.isFinite(time.getTime());
                  const prefix =
                    hit.sender || terms.some((t) => "you".includes(t))
                      ? sender + " · "
                      : "";
                  return (
                    <li key={hit.id}>
                      <button
                        type="button"
                        className="message-hit"
                        disabled={disabled}
                        aria-current={current === hit.id || undefined}
                        title={
                          path(chat) +
                          " · " +
                          (validTime ? time.toLocaleString() : "Unknown date")
                        }
                        onClick={() => pick(hit.chatId, hit.id)}
                      >
                        <span className="result-line">
                          {title(chat)}
                          <time
                            dateTime={
                              validTime ? time.toISOString() : undefined
                            }
                          >
                            {validTime
                              ? humanDate.format(hit.createdAt)
                              : "Unknown date"}
                          </time>
                        </span>
                        <span className="excerpt">
                          {section(chat) === "Archive" && "Archive · "}
                          <HighlightText
                            text={prefix + (hit.filename || hit.excerpt)}
                            terms={terms}
                          />
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {error ? (
              <div className="match-note">
                <p role="alert">Message search is unavailable.</p>
                <button
                  type="button"
                  className="button button-quiet"
                  onClick={() => {
                    setState({ page, loading: true });
                    setRetry((n) => n + 1);
                  }}
                >
                  Retry search
                </button>
              </div>
            ) : loading || !page ? (
              <p role="status" className="match-note">
                {loading && !page ? "Preparing message search…" : "Searching…"}
                {state.indexed !== undefined && state.indexed > 0 && (
                  <span className="search-progress" aria-hidden="true">
                    {state.indexed.toLocaleString()} messages indexed
                  </span>
                )}
              </p>
            ) : !hits.length ? (
              <div className="match-note" role="status">
                <strong>{empty ? "No results" : "No matching messages"}</strong>
                <p>
                  {range
                    ? "Try another word or change the dates."
                    : "Try another word or clear the search."}
                </p>
                <button
                  className="button button-quiet"
                  type="button"
                  onClick={clear}
                >
                  Clear search
                </button>
              </div>
            ) : (
              <>
                <span className="visually-hidden" role="status">
                  {hits.length} matching messages shown
                </span>
                {page.next && (
                  <button
                    type="button"
                    className="button button-quiet"
                    onClick={() => {
                      setState({ page, loading: true });
                      if (page.next) setMore({ cursor: page.next, chats });
                    }}
                  >
                    Show more
                  </button>
                )}
              </>
            )}
          </>
        )}
      </section>
    </div>
  );
}
