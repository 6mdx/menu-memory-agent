import { getServerDeps } from "@/lib/agent/deps";
import { getSessionUser } from "@/lib/session";

export async function GET(req: Request) {
  const user = await getSessionUser(req.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const conversations = await getServerDeps().store.listConversations(user.id);
  return Response.json({ conversations });
}
