"use client";

import { type ReactNode, useMemo, useState } from "react";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ConversationSidebar } from "./ConversationSidebar";
import { ShellContext } from "./ShellContext";
import { useIsDesktop } from "./useIsDesktop";

export function AppShell({ username, children }: { username: string; children: ReactNode }) {
  const isDesktop = useIsDesktop();
  const [version, setVersion] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const shell = useMemo(() => ({
    conversationsVersion: version,
    refreshConversations: () => setVersion((v) => v + 1),
    openSidebar: () => setSidebarOpen(true),
  }), [version]);
  const sidebar = <ConversationSidebar username={username} onNavigate={() => setSidebarOpen(false)} />;

  return (
    <ShellContext.Provider value={shell}>
      <TooltipProvider>
        <div className="flex h-dvh overflow-hidden bg-background">
          {isDesktop ? (
            <aside className="w-[260px] shrink-0 border-r">{sidebar}</aside>
          ) : (
            <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
              <SheetContent side="left" className="w-[280px] p-0">
                <SheetTitle className="sr-only">Chats</SheetTitle>
                {sidebar}
              </SheetContent>
            </Sheet>
          )}
          <main className="flex min-w-0 flex-1">{children}</main>
        </div>
        <Toaster theme="light" position="top-center" />
      </TooltipProvider>
    </ShellContext.Provider>
  );
}
