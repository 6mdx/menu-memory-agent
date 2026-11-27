import { convertToModelMessages, createUIMessageStreamResponse, toUIMessageStream, type UIMessage } from "ai";
import { after } from "next/server";
import { getServerDeps } from "@/lib/agent/deps";
import { updateProfile } from "@/lib/agent/naiveProfile";
import { runTurn } from "@/lib/agent/runTurn";
import { getDb } from "@/lib/db/client";
import { checkRateLimit, LIMITS } from "@/lib/ratelimit";
import { getSessionUser } from "@/lib/session";

export const maxDuration = 60;

export async function POST(req: Request) {
  const user = await getSessionUser(req.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });

  const body = (await req.json()) as { id?: string; messages?: UIMessage[] };
  const conversationId = body.id;
  // The system prompt is built server-side; never accept system messages from the client.
  const messages = (body.messages ?? []).filter((m) => m.role !== "system");
  const last = messages.at(-1);
  if (!conversationId || !last || last.role !== "user") {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  const lastText = last.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
  if (lastText.trim().length === 0 || lastText.length > LIMITS.maxMessageChars) {
    return Response.json({ error: `Messages must be 1 to ${LIMITS.maxMessageChars} characters.` }, { status: 400 });
  }

  const deps = getServerDeps();
  const limit = await checkRateLimit(getDb(), user.id, conversationId);
  if (!limit.ok) return Response.json({ error: limit.reason }, { status: limit.status });

  const result = await runTurn({
    userId: user.id,
    conversationId,
    // 1-based count of user messages including the current one (the last message is a user message, so >= 1).
    turnIndex: Math.max(1, messages.filter((m) => m.role === "user").length),
    variant: deps.variant,
    messages: await convertToModelMessages(messages),
    deps,
    abortSignal: req.signal,
  });

  if (deps.variant === "naive") {
    after(async () => {
      try {
        await updateProfile({ store: deps.store, userId: user.id, userText: lastText, assistantText: await result.text });
      } catch (err) {
        console.error("[naive] profile update failed", err);
      }
    });
  }

  return createUIMessageStreamResponse({ stream: toUIMessageStream({ stream: result.stream }) });
}
