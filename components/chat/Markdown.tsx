import ReactMarkdown from "react-markdown";

/** Assistant text. react-markdown does not render raw HTML (no rehype-raw), so model output can't inject markup. */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="prose prose-sm prose-stone max-w-none prose-p:my-2 prose-ul:my-2 prose-ol:my-2 prose-li:my-0.5 prose-strong:text-foreground">
      <ReactMarkdown>{text}</ReactMarkdown>
    </div>
  );
}
