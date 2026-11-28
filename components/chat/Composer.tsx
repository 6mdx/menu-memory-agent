"use client";

import { ArrowUp, Square } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { MAX_MESSAGE_CHARS } from "@/lib/chat/limits";

const COUNTER_FROM = 800;
const MAX_HEIGHT_PX = 6 * 24 + 16;

export function Composer({ busy, onSend, onStop, onDraftChange }: {
  busy: boolean; onSend: (text: string) => void; onStop: () => void; onDraftChange: (drafting: boolean) => void;
}) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    // An empty box keeps its natural height: measuring it on mount, while the shell is still
    // switching between desktop and mobile layouts, can return a stale, much taller scrollHeight.
    if (!text) return;
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT_PX)}px`;
  }, [text]);

  function submit() {
    const t = text.trim();
    if (!t || busy) return;
    onSend(t);
    setText("");
    onDraftChange(false);
  }

  return (
    <div className="bg-background px-4 pt-2 pb-4">
      <form
        className="mx-auto flex max-w-3xl items-end gap-2 rounded-2xl border bg-card p-2 shadow-sm focus-within:ring-2 focus-within:ring-ring/30"
        onSubmit={(e) => { e.preventDefault(); submit(); }}
      >
        <Textarea
          ref={ref}
          rows={1}
          value={text}
          maxLength={MAX_MESSAGE_CHARS}
          placeholder="Ask about the menu…"
          aria-label="Message"
          className="max-h-40 min-h-0 flex-1 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
          onChange={(e) => { setText(e.target.value); onDraftChange(e.target.value.length > 0); }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
          }}
        />
        {text.length >= COUNTER_FROM && (
          <span className="pb-2 text-xs text-muted-foreground tabular-nums">{text.length}/{MAX_MESSAGE_CHARS}</span>
        )}
        {busy ? (
          <Button type="button" size="icon" variant="secondary" onClick={onStop} aria-label="Stop"><Square className="size-4" /></Button>
        ) : (
          <Button type="submit" size="icon" disabled={!text.trim()} aria-label="Send"><ArrowUp className="size-4" /></Button>
        )}
      </form>
    </div>
  );
}
