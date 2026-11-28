import { getServerDeps } from "@/lib/agent/deps";
import { isUuid } from "@/lib/chat/ids";
import { describeFact } from "@/lib/memory/types";
import { getSessionUser } from "@/lib/session";

export async function GET(req: Request) {
  const user = await getSessionUser(req.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const conversationId = new URL(req.url).searchParams.get("conversationId") ?? "";
  if (!isUuid(conversationId)) return Response.json({ error: "Not found" }, { status: 404 });
  const { store } = getServerDeps();
  // "missing" is a new chat that has no row yet: it still shows permanent facts.
  if ((await store.conversationAccess(user.id, conversationId)) === "other") return Response.json({ error: "Not found" }, { status: 404 });
  const facts = await store.activeFacts(user.id, conversationId);
  return Response.json({
    facts: facts.map((f) => ({
      id: f.id, type: f.type, value: f.value, label: describeFact(f), strength: f.strength,
      scope: f.scope, sourceQuote: f.sourceQuote, decidedBy: f.decidedBy,
    })),
  });
}
