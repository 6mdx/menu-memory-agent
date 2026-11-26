import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ChatApp } from "@/components/ChatApp";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await getSessionUser(await headers());
  if (!user) redirect("/login");
  return <ChatApp username={user.username} />;
}
