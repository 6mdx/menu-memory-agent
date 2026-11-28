"use client";

import { Check, Pencil, Trash2, X } from "lucide-react";
import { useState } from "react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { FactType } from "@/lib/memory/types";
import type { PanelFact } from "./useFacts";

const GROUPS: Array<[FactType, string, string]> = [
  ["allergy", "Allergies", "🚫"], ["diet", "Diet", "🌱"], ["dislike", "Dislikes", "👎"],
  ["like", "Likes", "👍"], ["budget", "Budget", "💰"], ["spice", "Spice", "🌶"],
];
const FIELD: Record<FactType, string> = {
  allergy: "allergen", diet: "diet", like: "target", dislike: "target", budget: "maxSar", spice: "maxLevel",
};

export function MemoryDrawer({ facts, reload }: { facts: PanelFact[]; reload: () => Promise<void> }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function remove(f: PanelFact) {
    const res = await fetch(`/api/facts/${f.id}`, { method: "DELETE" });
    if (!res.ok) { setError("Couldn't delete that. Try again."); return; }
    setError(null);
    await reload();
  }

  async function save(f: PanelFact) {
    const field = FIELD[f.type];
    const numeric = field === "maxSar" || field === "maxLevel";
    const value = numeric ? Number(draft) : draft;
    if (numeric && (draft.trim() === "" || !Number.isFinite(value))) { setError("Enter a number"); return; }
    const res = await fetch(`/api/facts/${f.id}`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ [field]: value }),
    });
    if (!res.ok) {
      let message = "Could not save. Try again.";
      try { message = ((await res.json()) as { error?: string }).error ?? message; } catch { /* non-JSON error body */ }
      setError(message);
      return;
    }
    setEditing(null);
    setError(null);
    await reload();
  }

  return (
    <div className="flex h-full flex-col">
      <div className="border-b px-4 py-4">
        <h2 className="font-semibold">What I know about you</h2>
        <p className="text-xs text-muted-foreground">Allergies are always enforced. Everything else guides suggestions.</p>
      </div>
      <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
        {facts.length === 0 && <p className="text-sm text-muted-foreground">Nothing yet. Tell me about allergies, diet or tastes.</p>}
        {GROUPS.map(([type, title, icon]) => {
          const group = facts.filter((f) => f.type === type);
          if (group.length === 0) return null;
          return (
            <section key={type} className="space-y-2">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                <span aria-hidden>{icon}</span> {title}
              </h3>
              {group.map((f) => (
                <div key={f.id} className="rounded-lg border bg-card px-3 py-2 text-sm">
                  {editing === f.id ? (
                    <div className="flex items-center gap-1.5">
                      <Input value={draft} onChange={(e) => setDraft(e.target.value)} className="h-8" autoFocus aria-label={`Edit ${f.label}`} />
                      <Button size="icon" className="size-8" onClick={() => void save(f)} aria-label="Save"><Check className="size-4" /></Button>
                      <Button size="icon" variant="ghost" className="size-8" onClick={() => setEditing(null)} aria-label="Cancel"><X className="size-4" /></Button>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <div className="min-w-0 flex-1 cursor-default">
                            <div className="truncate">{f.label}</div>
                            <div className="mt-1 flex gap-1">
                              <Badge variant="secondary" className="text-[10px]">{f.scope === "conversation" ? "This chat" : "Always"}</Badge>
                              <Badge variant="outline" className="text-[10px]">{f.strength === "hard" ? "Hard" : "Soft"}</Badge>
                            </div>
                          </div>
                        </TooltipTrigger>
                        <TooltipContent side="left" className="max-w-60">“{f.sourceQuote}”</TooltipContent>
                      </Tooltip>
                      <Button size="icon" variant="ghost" className="size-7" aria-label={`Edit ${f.label}`}
                        onClick={() => { setEditing(f.id); setDraft(String(f.value[FIELD[f.type]] ?? "")); }}>
                        <Pencil className="size-3.5" />
                      </Button>
                      <DeleteFactButton fact={f} onConfirm={() => void remove(f)} />
                    </div>
                  )}
                </div>
              ))}
            </section>
          );
        })}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
    </div>
  );
}

function DeleteFactButton({ fact, onConfirm }: { fact: PanelFact; onConfirm: () => void }) {
  const button = (
    <Button size="icon" variant="ghost" className="size-7" aria-label={`Delete ${fact.label}`}
      onClick={fact.type === "allergy" ? undefined : onConfirm}>
      <Trash2 className="size-3.5" />
    </Button>
  );
  if (fact.type !== "allergy") return button;
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{button}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove &quot;{fact.label}&quot;?</AlertDialogTitle>
          <AlertDialogDescription>Dishes containing it will be recommended again.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>Remove</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
