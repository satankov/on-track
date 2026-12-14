import { memo, useId, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Root, RootContent } from "hast";
import { remarkSoftBreaks } from "../domain/markdown-parser.js";

const heading = ({ children }: { children?: ReactNode }) => (
  <strong className="board-excerpt-heading">{children}</strong>
);

// Source navigation owns the card. Keep destinations, remote media, and task
// edits inside the original conversation while preserving their readable labels.
const components: Components = {
  a: ({ children }) => <span>{children}</span>,
  img: ({ alt }) => <span>{alt || "Image"}</span>,
  input: ({ checked }) => (
    <span role="img" aria-label={checked ? "Checked" : "Unchecked"}>
      {checked ? "☑" : "☐"}
    </span>
  ),
  h1: heading,
  h2: heading,
  h3: heading,
  h4: heading,
  h5: heading,
  h6: heading,
};

function hasContent(node: Root | RootContent): boolean {
  if (node.type === "text") return !!node.value.trim();
  if (node.type !== "element" && node.type !== "root") return false;
  if (
    node.type === "element" &&
    (node.tagName === "img" || node.tagName === "input")
  )
    return true;
  return node.children.some(hasContent);
}

/** Raw HTML and a reference definition on its own can leave an empty preview. */
function emptyExcerpt() {
  return (root: Root) => {
    if (!hasContent(root)) root.children = [{ type: "text", value: "Message" }];
  };
}

export const DashboardExcerpt = memo(function DashboardExcerpt({
  body,
}: {
  body: string;
}) {
  const footnotePrefix = useId();
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkSoftBreaks]}
      remarkRehypeOptions={{ clobberPrefix: footnotePrefix + "-" }}
      rehypePlugins={[emptyExcerpt]}
      skipHtml
      components={components}
    >
      {body}
    </ReactMarkdown>
  );
});
