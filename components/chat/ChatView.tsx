"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { AlertCircle, Brain, Menu } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useShell } from "@/components/shell/ShellContext";
import { useIsDesktop } from "@/components/shell/useIsDesktop";
import { Button } from "@/components/ui/button";
import { errorText, memoryNoteOf, quickRepliesFor } from "@/lib/chat/parts";
import { makeTitle, textOf } from "@/lib/chat/title";
import { cn } from "@/lib/utils";
import { Composer } from "./Composer";
import { MessageList } from "./MessageList";

export function ChatView({ conversationId, initialMessages, memoryCount, memoryPulse, memoryOpen, onToggleMemory, onMemoryChange, onTurnFinished }: {
  conversationId: string;
  initialMessages: UIMessage[];
  memoryCount: number;
  memoryPulse: number;
  memoryOpen: boolean;
  onToggleMemory: () => void;
  onMemoryChange: () => void;
  onTurnFinished: () => void;
}) {
  const { refreshConversations, openSidebar } = useShell();
  const isDesktop = useIsDesktop();
  const [drafting, setDrafting] = useState(false);
  const [transport] = useState(() => new DefaultChatTransport({
    api: "/api/chat",
    // The server owns history: send only the conversation id and the newest message.
    prepareSendMessagesRequest: ({ id, messages }) => ({ body: { id, message: messages.at(-1) } }),
  }));
  const { messages, sendMessage, status, error, stop, regenerate, clearError } = useChat({
    id: conversationId,
    messages: initialMessages,
    transport,
    onFinish: () => { onTurnFinished(); refreshConversations(); },
  });

  // Toast memory changes that arrive live; parts loaded with the page were already seen.
  const initialIds = useRef(new Set(initialMessages.map((m) => m.id)));
  const toasted = useRef(new Set<string>());
  useEffect(() => {
    for (const m of messages) {
      if (m.role !== "assistant" || initialIds.current.has(m.id)) continue;
      m.parts.forEach((p, i) => {
        const note = memoryNoteOf(p);
        const key = `${m.id}:${i}`;
        if (note && !toasted.current.has(key)) {
          toasted.current.add(key);
          toast(`🧠 ${note}`);
          onMemoryChange();
        }
      });
    }
  }, [messages, onMemoryChange]);

  const busy = status === "submitted" || status === "streaming";
  const send = (text: string) => {
    if (busy || !text.trim()) return;
    clearError();
    setDrafting(false);
    void sendMessage({ text: text.trim() });
  };
  const firstUser = messages.find((m) => m.role === "user");
  const title = firstUser ? makeTitle(textOf(firstUser.parts)) : "New chat";
  const quickReplies = busy || drafting ? [] : quickRepliesFor(messages.at(-1));

  return (
    <section className="flex min-w-0 flex-1 flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b px-3">
        {!isDesktop && (
          <Button variant="ghost" size="icon" onClick={openSidebar} aria-label="Open chats"><Menu className="size-5" /></Button>
        )}
        <h1 className="truncate font-medium">{title}</h1>
        <div className="flex-1" />
        <Button variant={memoryOpen ? "secondary" : "outline"} size="sm" className="gap-1.5 rounded-full" onClick={onToggleMemory}
          aria-pressed={memoryOpen} aria-label={`Memory, ${memoryCount} facts`}>
          <Brain className="size-4" /> Memory
          <span key={memoryPulse} className={cn("rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground", memoryPulse > 0 && "animate-pop")}>
            {memoryCount}
          </span>
        </Button>
      </header>
      <MessageList messages={messages} status={status} quickReplies={quickReplies} onSend={send} />
      {error && (
        <div className="mx-auto mb-1 flex w-full max-w-3xl items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-2 text-sm text-destructive">
          <AlertCircle className="size-4 shrink-0" />
          <span className="flex-1">{errorText(error)}</span>
          <Button size="sm" variant="outline" onClick={() => { clearError(); void regenerate(); }}>Retry</Button>
        </div>
      )}
      <Composer busy={busy} onSend={send} onStop={() => void stop()} onDraftChange={setDrafting} />
    </section>
  );
}
