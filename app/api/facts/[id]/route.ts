import { getServerDeps } from "@/lib/agent/deps";
import { editFact, FactPatch } from "@/lib/memory/edit";
import { getSessionUser } from "@/lib/session";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  const user = await getSessionUser(req.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const parsed = FactPatch.safeParse(await req.json());
  if (!parsed.success) return Response.json({ error: "Invalid edit" }, { status: 400 });
  const r = await editFact(getServerDeps().store, user.id, (await params).id, parsed.data);
  return r.ok ? Response.json({ id: r.fact.id }) : Response.json({ error: r.error }, { status: r.status });
}

export async function DELETE(req: Request, { params }: Ctx) {
  const user = await getSessionUser(req.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const ok = await getServerDeps().store.forgetFact(user.id, (await params).id);
  return ok ? Response.json({ ok: true }) : Response.json({ error: "Not found" }, { status: 404 });
}
