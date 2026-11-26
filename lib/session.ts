import { auth } from "./auth";

export interface SessionUser { id: string; username: string }

export async function getSessionUser(headers: Headers): Promise<SessionUser | null> {
  const s = await auth.api.getSession({ headers });
  if (!s) return null;
  const u = s.user as typeof s.user & { username?: string | null };
  return { id: u.id, username: u.username ?? u.name };
}
