"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useState } from "react";
import type { RecommendOutput } from "@/lib/agent/tools";
import type { ProposeResult } from "@/lib/memory/propose";
import { ItemCard } from "./ItemCard";

type LooseToolPart = { type: string; state?: string; output?: unknown };

function renderPart(part: UIMessage["parts"][number], key: string) {
  if (part.type === "text") return <p key={key}>{part.text}</p>;
  if (!part.type.startsWith("tool-")) return null;
  const tp = part as unknown as LooseToolPart;
  if (tp.state !== "output-available") return null;
  if (tp.type === "tool-recommend_items") {
    const out = tp.output as RecommendOutput;
    return <div key={key} className="cards">{out.recommended.map((r) => <ItemCard key={r.id} item={r} />)}</div>;
  }
  if (tp.type === "tool-propose_memory" || tp.type === "tool-forget_memory") {
    const out = tp.output as ProposeResult;
    if (["committed", "superseded", "removed"].includes(out.status)) return <div key={key} className="memory-note">🧠 {out.message}</div>;
  }
  return null;
}

export function Chat({ conversationId, onTurnFinished }: { conversationId: string; onTurnFinished: () => void }) {
  const [input, setInput] = useState("");
  const { messages, sendMessage, status, error } = useChat({
    id: conversationId,
    transport: new DefaultChatTransport({ api: "/api/chat" }),
    onFinish: () => onTurnFinished(),
  });
  const busy = status === "submitted" || status === "streaming";

  return (
    <section className="chat">
      <div className="messages">
        {messages.length === 0 && <p className="memory-note">Ask for a recommendation, or tell me about allergies and tastes.</p>}
        {messages.map((m) => (
          <div key={m.id} className={`msg ${m.role}`}>{m.parts.map((part, i) => renderPart(part, `${m.id}-${i}`))}</div>
        ))}
      </div>
      {error && <p className="error">{error.message}</p>}
      <form onSubmit={(e) => {
        e.preventDefault();
        const text = input.trim();
        if (!text || busy) return;
        void sendMessage({ text });
        setInput("");
      }}>
        <input value={input} onChange={(e) => setInput(e.target.value)} maxLength={1000} placeholder="Ask about the menu…" disabled={busy} />
        <button disabled={busy}>Send</button>
      </form>
    </section>
  );
}
