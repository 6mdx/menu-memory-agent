"use client";

import { LogOut, Plus, Trash2 } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { authClient } from "@/lib/auth-client";
import { groupByDay } from "@/lib/chat/groupByDay";
import { cn } from "@/lib/utils";
import { useShell } from "./ShellContext";

interface Summary { id: string; title: string | null; updatedAt: string }

export function ConversationSidebar({ username, onNavigate }: { username: string; onNavigate: () => void }) {
  const router = useRouter();
  const params = useParams<{ id?: string }>();
  const activeId = params.id;
  const { conversationsVersion } = useShell();
  const [items, setItems] = useState<Summary[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const res = await fetch("/api/conversations");
      if (!res.ok) throw new Error(String(res.status));
      setItems(((await res.json()) as { conversations: Summary[] }).conversations);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => { void load(); }, [load, conversationsVersion]);

  function open(id: string) {
    router.push(`/c/${id}`);
    onNavigate();
  }

  async function remove(id: string) {
    const res = await fetch(`/api/conversations/${id}`, { method: "DELETE" });
    if (!res.ok) { toast.error("Couldn't delete the chat"); return; }
    setItems((xs) => xs?.filter((x) => x.id !== id) ?? null);
    if (id === activeId) open(crypto.randomUUID());
  }

  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex items-center gap-2 px-4 py-4">
        <span className="text-xl" aria-hidden>🌶</span>
        <span className="font-semibold">Spice Route Kitchen</span>
      </div>
      <div className="px-3">
        <Button className="w-full justify-start gap-2" onClick={() => open(crypto.randomUUID())}>
          <Plus className="size-4" /> New chat
        </Button>
      </div>
      <nav className="mt-3 flex-1 overflow-y-auto px-2 pb-2" aria-label="Conversations">
        {items === null && !failed && (
          <div className="space-y-2 px-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-8 w-full" />)}</div>
        )}
        {failed && (
          <p className="px-2 text-sm text-muted-foreground">
            Couldn&apos;t load chats · <button className="underline" onClick={() => void load()}>Retry</button>
          </p>
        )}
        {items?.length === 0 && <p className="px-2 text-sm text-muted-foreground">No chats yet.</p>}
        {groupByDay(items ?? [], new Date()).map((g) => (
          <div key={g.label} className="mb-3">
            <div className="px-2 pb-1 text-xs font-medium text-muted-foreground">{g.label}</div>
            {g.items.map((c) => (
              <ConversationRow key={c.id} title={c.title ?? "New chat"} active={c.id === activeId}
                onOpen={() => open(c.id)} onDelete={() => void remove(c.id)} />
            ))}
          </div>
        ))}
      </nav>
      <div className="border-t p-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="w-full justify-start gap-2">
              <span className="flex size-7 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                {username.slice(0, 1).toUpperCase()}
              </span>
              <span className="truncate">{username}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuItem onSelect={async () => { await authClient.signOut(); window.location.href = "/login"; }}>
              <LogOut className="size-4" /> Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

function ConversationRow({ title, active, onOpen, onDelete }: { title: string; active: boolean; onOpen: () => void; onDelete: () => void }) {
  return (
    <div className={cn("group flex items-center rounded-md text-sm", active ? "bg-sidebar-accent font-medium" : "hover:bg-sidebar-accent/60")}>
      <button className="min-w-0 flex-1 truncate px-2 py-2 text-left" onClick={onOpen} title={title} aria-current={active ? "page" : undefined}>
        {title}
      </button>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`Delete ${title}`}
            className="size-7 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100">
            <Trash2 className="size-4" />
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this chat?</AlertDialogTitle>
            <AlertDialogDescription>
              Its messages and anything remembered only for this chat are deleted. Things remembered &quot;always&quot; are kept.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={onDelete}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
