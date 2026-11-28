"use client";

import { useCallback, useEffect, useState } from "react";
import type { FactType } from "@/lib/memory/types";

export interface PanelFact {
  id: string; type: FactType; value: Record<string, unknown>; label: string;
  strength: "hard" | "soft"; scope: "permanent" | "conversation"; sourceQuote: string; decidedBy: string;
}

/** Facts for the drawer and the header count. Lives above the drawer so the count survives the drawer closing. */
export function useFacts(conversationId: string, version: number) {
  const [facts, setFacts] = useState<PanelFact[]>([]);
  const reload = useCallback(async () => {
    const res = await fetch(`/api/facts?conversationId=${encodeURIComponent(conversationId)}`);
    if (res.ok) setFacts(((await res.json()) as { facts: PanelFact[] }).facts);
  }, [conversationId]);
  useEffect(() => { void reload(); }, [reload, version]);
  return { facts, reload };
}
