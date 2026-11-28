import type { UIMessage } from "ai";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ConversationView } from "@/components/chat/ConversationView";
import { Button } from "@/components/ui/button";
import { getServerDeps } from "@/lib/agent/deps";
import { isUuid } from "@/lib/chat/ids";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getSessionUser(await headers());
  if (!user) redirect("/login");
  const stored = isUuid(id) ? await getServerDeps().store.getMessages(user.id, id) : null;
  if (stored === null) return <ConversationNotFound />;
  return <ConversationView key={id} conversationId={id} initialMessages={stored as unknown as UIMessage[]} />;
}

function ConversationNotFound() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-lg font-semibold">Conversation not found</h1>
      <p className="text-sm text-muted-foreground">It may have been deleted, or the link is wrong.</p>
      <Button asChild><Link href="/">New chat</Link></Button>
    </div>
  );
}
