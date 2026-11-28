import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** A new chat gets a fresh id; nothing is stored until the first message. Auth is checked in app/c/layout.tsx. */
export default function Home() {
  redirect(`/c/${randomUUID()}`);
}
