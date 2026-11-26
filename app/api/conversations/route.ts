import { getServerDeps } from "@/lib/agent/deps";
import { getSessionUser } from "@/lib/session";

export async function POST(req: Request) {
  const user = await getSessionUser(req.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const id = await getServerDeps().store.createConversation(user.id);
  return Response.json({ id });
}
