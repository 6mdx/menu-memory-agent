"use client";

import { useCallback, useEffect, useState } from "react";
import type { FactType } from "@/lib/memory/types";

interface PanelFact {
  id: string; type: FactType; value: Record<string, unknown>; label: string;
  strength: "hard" | "soft"; scope: "permanent" | "conversation"; sourceQuote: string; decidedBy: string;
}

const GROUPS: Array<[FactType, string]> = [
  ["allergy", "Allergies"], ["diet", "Diet"], ["dislike", "Dislikes"], ["like", "Likes"], ["budget", "Budget"], ["spice", "Spice"],
];
const FIELD: Record<FactType, string> = {
  allergy: "allergen", diet: "diet", like: "target", dislike: "target", budget: "maxSar", spice: "maxLevel",
};

export function PreferencesPanel({ conversationId, version }: { conversationId: string; version: number }) {
  const [facts, setFacts] = useState<PanelFact[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/facts?conversationId=${encodeURIComponent(conversationId)}`);
    if (res.ok) setFacts(((await res.json()) as { facts: PanelFact[] }).facts);
  }, [conversationId]);

  useEffect(() => { void load(); }, [load, version]);

  async function remove(f: PanelFact) {
    if (f.type === "allergy" && !window.confirm(`Remove "${f.label}"? Dishes containing it will be recommended again.`)) return;
    await fetch(`/api/facts/${f.id}`, { method: "DELETE" });
    await load();
  }

  async function save(f: PanelFact) {
    const field = FIELD[f.type];
    const numeric = field === "maxSar" || field === "maxLevel";
    const value = numeric ? Number(draft) : draft;
    if (numeric && (draft.trim() === "" || !Number.isFinite(value))) { setError("Enter a number"); return; }
    const res = await fetch(`/api/facts/${f.id}`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ [field]: value }),
    });
    if (!res.ok) { setError(((await res.json()) as { error: string }).error); return; }
    setEditing(null);
    setError(null);
    await load();
  }

  return (
    <aside className="panel">
      <h3>What I know about you</h3>
      {facts.length === 0 && <p className="memory-note">Nothing yet. Tell me about allergies, diet or tastes.</p>}
      {GROUPS.map(([type, title]) => {
        const group = facts.filter((f) => f.type === type);
        if (group.length === 0) return null;
        return (
          <div className="group" key={type}>
            <strong>{title}</strong>
            {group.map((f) => (
              <div className="fact" key={f.id}>
                {f.label}
                <span className="badge">{f.scope === "conversation" ? "this conversation" : "always"}</span>
                <span className="badge">{f.strength}</span>
                <div className="quote">“{f.sourceQuote}”</div>
                {editing === f.id ? (
                  <div className="actions">
                    <input value={draft} onChange={(e) => setDraft(e.target.value)} />
                    <button onClick={() => void save(f)}>Save</button>
                    <button className="secondary" onClick={() => setEditing(null)}>Cancel</button>
                  </div>
                ) : (
                  <div className="actions">
                    <button className="secondary" onClick={() => { setEditing(f.id); setDraft(String(f.value[FIELD[f.type]] ?? "")); }}>Edit</button>
                    <button className="secondary" onClick={() => void remove(f)}>Delete</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        );
      })}
      {error && <p className="error">{error}</p>}
    </aside>
  );
}
