"use client";

import type { UIMessage } from "ai";

export function ConversationView({ conversationId, initialMessages }: { conversationId: string; initialMessages: UIMessage[] }) {
  return (
    <div className="p-6 text-sm text-muted-foreground">
      Conversation {conversationId} · {initialMessages.length} messages (chat view arrives in Task 12)
    </div>
  );
}
