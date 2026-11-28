"use client";

import type { ChatStatus, UIMessage } from "ai";
import { ArrowDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { memoryNoteOf, type QuickReply, recommendedCardsOf } from "@/lib/chat/parts";
import { textOf } from "@/lib/chat/title";
import { DishRow } from "./DishCard";
import { Markdown } from "./Markdown";

const SUGGESTIONS = ["Something vegan under 40 SAR", "I'm allergic to peanuts", "What's spicy today?", "Surprise me with a dessert"];
const NEAR_BOTTOM_PX = 80;

function Avatar() {
  return <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary text-base" aria-hidden>🌶</div>;
}

function MemoryNote({ text }: { text: string }) {
  return (
    <div className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/5 px-3 py-1 text-xs text-primary">
      🧠 {text}
    </div>
  );
}

function AssistantPart({ part }: { part: UIMessage["parts"][number] }) {
  if (part.type === "text") return part.text ? <Markdown text={part.text} /> : null;
  const cards = recommendedCardsOf(part);
  if (cards) return <DishRow cards={cards} />;
  const note = memoryNoteOf(part);
  if (note) return <MemoryNote text={note} />;
  return null;
}

function MessageItem({ message }: { message: UIMessage }) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] rounded-2xl rounded-br-md bg-primary px-4 py-2 whitespace-pre-wrap text-primary-foreground">
          {textOf(message.parts)}
        </div>
      </div>
    );
  }
  return (
    <div className="flex gap-3">
      <Avatar />
      <div className="min-w-0 flex-1 space-y-3 pt-1">
        {message.parts.map((p, i) => <AssistantPart key={i} part={p} />)}
      </div>
    </div>
  );
}

function TypingIndicator() {
  return (
    <div className="flex gap-3" aria-label="Assistant is typing">
      <Avatar />
      <div className="flex items-center gap-1 rounded-2xl border bg-card px-4 py-3">
        {[0, 150, 300].map((d) => (
          <span key={d} className="size-2 animate-bounce rounded-full bg-muted-foreground/60" style={{ animationDelay: `${d}ms` }} />
        ))}
      </div>
    </div>
  );
}

function EmptyState({ onPick }: { onPick: (text: string) => void }) {
  return (
    <div className="flex flex-col items-center gap-4 pt-16 text-center">
      <div className="text-4xl" aria-hidden>🌶</div>
      <h2 className="text-xl font-semibold">Marhaba! What are you in the mood for?</h2>
      <p className="max-w-md text-sm text-muted-foreground">
        Ask for a recommendation, or tell me about allergies, diet and tastes. I&apos;ll remember them.
      </p>
      <div className="flex max-w-lg flex-wrap justify-center gap-2">
        {SUGGESTIONS.map((s) => <Button key={s} variant="outline" className="rounded-full" onClick={() => onPick(s)}>{s}</Button>)}
      </div>
    </div>
  );
}

function hasVisibleContent(m: UIMessage | undefined): boolean {
  return !!m && m.role === "assistant" && m.parts.some((p) => (p.type === "text" && p.text.length > 0) || (p.type.startsWith("tool-") && (recommendedCardsOf(p) !== null || memoryNoteOf(p) !== null)));
}

export function MessageList({ messages, status, quickReplies, onSend }: {
  messages: UIMessage[]; status: ChatStatus; quickReplies: QuickReply[]; onSend: (text: string) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const [unseen, setUnseen] = useState(false);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (atBottom.current) el.scrollTop = el.scrollHeight;
    else setUnseen(true);
  }, [messages, status]);

  function onScroll() {
    const el = scroller.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
    if (atBottom.current) setUnseen(false);
  }

  function scrollDown() {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
    setUnseen(false);
  }

  const busy = status === "submitted" || status === "streaming";
  const showTyping = busy && !hasVisibleContent(messages.at(-1));

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={scroller} onScroll={onScroll} className="h-full overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6">
          {messages.length === 0 ? <EmptyState onPick={onSend} /> : messages
            // An assistant message with nothing to show yet (or after a failed turn) would be a bare avatar.
            .filter((m) => m.role === "user" || hasVisibleContent(m))
            .map((m) => <MessageItem key={m.id} message={m} />)}
          {showTyping && <TypingIndicator />}
          {quickReplies.length > 0 && (
            <div className="flex flex-wrap gap-2 pl-11">
              {quickReplies.map((q) => (
                <Button key={q.label} variant="outline" size="sm" className="rounded-full" onClick={() => onSend(q.text)}>{q.label}</Button>
              ))}
            </div>
          )}
        </div>
      </div>
      {unseen && (
        <Button size="sm" className="absolute bottom-3 left-1/2 -translate-x-1/2 gap-1 rounded-full shadow" onClick={scrollDown}>
          <ArrowDown className="size-4" /> New messages
        </Button>
      )}
    </div>
  );
}
