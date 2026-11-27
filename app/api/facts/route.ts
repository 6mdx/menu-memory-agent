import { getServerDeps } from "@/lib/agent/deps";
import { describeFact } from "@/lib/memory/types";
import { getSessionUser } from "@/lib/session";

export async function GET(req: Request) {
  const user = await getSessionUser(req.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const conversationId = new URL(req.url).searchParams.get("conversationId") ?? "";
  const { store } = getServerDeps();
  if (!(await store.ownsConversation(user.id, conversationId))) return Response.json({ error: "Not found" }, { status: 404 });
  const facts = await store.activeFacts(user.id, conversationId);
  return Response.json({
    facts: facts.map((f) => ({
      id: f.id, type: f.type, value: f.value, label: describeFact(f), strength: f.strength,
      scope: f.scope, sourceQuote: f.sourceQuote, decidedBy: f.decidedBy,
    })),
  });
}
