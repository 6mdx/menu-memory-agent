"use client";

import type { UIMessage } from "ai";
import { useCallback, useEffect, useState } from "react";
import { MemoryDrawer } from "@/components/memory/MemoryDrawer";
import { useFacts } from "@/components/memory/useFacts";
import { useIsDesktop } from "@/components/shell/useIsDesktop";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { ChatView } from "./ChatView";

const DRAWER_KEY = "memoryDrawerOpen";

/** Desktop: docked drawer, open by default, remembered in localStorage. Mobile: a sheet that starts closed. */
function useMemoryOpen(isDesktop: boolean) {
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(isDesktop && localStorage.getItem(DRAWER_KEY) !== "false"); }, [isDesktop]);
  const set = useCallback((v: boolean) => {
    setOpen(v);
    if (isDesktop) localStorage.setItem(DRAWER_KEY, String(v));
  }, [isDesktop]);
  return [open, set] as const;
}

export function ConversationView({ conversationId, initialMessages }: { conversationId: string; initialMessages: UIMessage[] }) {
  const isDesktop = useIsDesktop();
  const [memoryOpen, setMemoryOpen] = useMemoryOpen(isDesktop);
  const [factsVersion, setFactsVersion] = useState(0);
  const [pulse, setPulse] = useState(0);
  const { facts, reload } = useFacts(conversationId, factsVersion);
  const onMemoryChange = useCallback(() => { setPulse((p) => p + 1); setFactsVersion((v) => v + 1); }, []);
  const drawer = <MemoryDrawer facts={facts} reload={reload} />;

  return (
    <div className="flex min-w-0 flex-1">
      <ChatView
        conversationId={conversationId}
        initialMessages={initialMessages}
        memoryCount={facts.length}
        memoryPulse={pulse}
        memoryOpen={memoryOpen}
        onToggleMemory={() => setMemoryOpen(!memoryOpen)}
        onMemoryChange={onMemoryChange}
        onTurnFinished={() => setFactsVersion((v) => v + 1)}
      />
      {isDesktop ? (
        <aside className={cn("w-[340px] shrink-0 border-l bg-card", !memoryOpen && "hidden")} aria-label="Memory">{drawer}</aside>
      ) : (
        <Sheet open={memoryOpen} onOpenChange={setMemoryOpen}>
          <SheetContent side="right" className="w-[340px] p-0 sm:max-w-[340px]">
            <SheetTitle className="sr-only">Memory</SheetTitle>
            {drawer}
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}
