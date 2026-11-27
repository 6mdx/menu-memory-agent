"use client";

import { useCallback, useEffect, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { Chat } from "./Chat";
import { PreferencesPanel } from "./PreferencesPanel";

export function ChatApp({ username }: { username: string }) {
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [factsVersion, setFactsVersion] = useState(0);

  const newConversation = useCallback(async () => {
    const res = await fetch("/api/conversations", { method: "POST" });
    const { id } = (await res.json()) as { id: string };
    setConversationId(id);
    setFactsVersion((v) => v + 1);
  }, []);

  useEffect(() => { void newConversation(); }, [newConversation]);

  return (
    <div className="layout">
      <header>
        <strong>Spice Route Kitchen</strong>
        <span className="spacer" />
        <span>{username}</span>
        <button className="secondary" onClick={() => void newConversation()}>New conversation</button>
        <button className="secondary" onClick={async () => { await authClient.signOut(); window.location.href = "/login"; }}>Sign out</button>
      </header>
      {conversationId
        ? <Chat key={conversationId} conversationId={conversationId} onTurnFinished={() => setFactsVersion((v) => v + 1)} />
        : <p className="memory-note">Starting…</p>}
      {conversationId && <PreferencesPanel conversationId={conversationId} version={factsVersion} />}
    </div>
  );
}
