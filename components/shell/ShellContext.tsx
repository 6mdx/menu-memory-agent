"use client";

import { createContext, useContext } from "react";

export interface Shell {
  conversationsVersion: number;
  refreshConversations: () => void;
  openSidebar: () => void;
}

export const ShellContext = createContext<Shell | null>(null);

export function useShell(): Shell {
  const s = useContext(ShellContext);
  if (!s) throw new Error("useShell must be used inside AppShell");
  return s;
}
