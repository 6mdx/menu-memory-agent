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
  const load = useCallback(async (): Promise<PanelFact[] | null> => {
    const res = await fetch(`/api/facts?conversationId=${encodeURIComponent(conversationId)}`);
    return res.ok ? ((await res.json()) as { facts: PanelFact[] }).facts : null;
  }, [conversationId]);
  const reload = useCallback(async () => {
    const next = await load();
    if (next) setFacts(next);
  }, [load]);
  useEffect(() => {
    let ignore = false;
    void load().then((next) => { if (!ignore && next) setFacts(next); }).catch(() => {});
    return () => { ignore = true; };
  }, [load, version]);
  return { facts, reload };
}
