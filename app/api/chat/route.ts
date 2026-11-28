import { convertToModelMessages, createIdGenerator, createUIMessageStreamResponse, toUIMessageStream } from "ai";
import { after } from "next/server";
import { getServerDeps } from "@/lib/agent/deps";
import { updateProfile } from "@/lib/agent/naiveProfile";
import { runTurn } from "@/lib/agent/runTurn";
import { isUuid } from "@/lib/chat/ids";
import { textOf } from "@/lib/chat/title";
import { buildTurnHistory, MessageIdConflictError, sanitizeUserMessage, toStoredMessage } from "@/lib/chat/turnHistory";
import { getDb } from "@/lib/db/client";
import { ConversationAccessError } from "@/lib/memory/store";
import { checkRateLimit } from "@/lib/ratelimit";
import { getSessionUser } from "@/lib/session";

export const maxDuration = 60;

const messageId = createIdGenerator({ prefix: "msg", size: 16 });

export async function POST(req: Request) {
  const user = await getSessionUser(req.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });

  // The client sends only { id, message }. History is loaded from the database, never trusted from the client.
  const body = (await req.json().catch(() => null)) as { id?: unknown; message?: unknown } | null;
  if (!isUuid(body?.id)) return Response.json({ error: "Bad request" }, { status: 400 });
  const conversationId = body.id;
  const parsed = sanitizeUserMessage(body.message);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });

  const deps = getServerDeps();
  try {
    await deps.store.ensureConversation(user.id, conversationId);
  } catch (err) {
    if (err instanceof ConversationAccessError) return Response.json({ error: "Forbidden" }, { status: 403 });
    throw err;
  }

  const limit = await checkRateLimit(getDb(), user.id, conversationId);
  if (!limit.ok) return Response.json({ error: limit.reason }, { status: limit.status });

  let history: Awaited<ReturnType<typeof buildTurnHistory>>;
  try {
    history = await buildTurnHistory(deps.store, user.id, conversationId, parsed.message);
  } catch (err) {
    if (err instanceof MessageIdConflictError) return Response.json({ error: "Bad request" }, { status: 400 });
    throw err;
  }
  const { messages, turnIndex } = history;

  const result = await runTurn({
    userId: user.id,
    conversationId,
    turnIndex,
    variant: deps.variant,
    messages: await convertToModelMessages(messages, { ignoreIncompleteToolCalls: true }),
    deps,
    abortSignal: req.signal,
  });

  if (deps.variant === "naive") {
    const userText = textOf(parsed.message.parts);
    after(async () => {
      try {
        await updateProfile({ store: deps.store, userId: user.id, userText, assistantText: await result.text });
      } catch (err) {
        console.error("[naive] profile update failed", err);
      }
    });
  }

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      originalMessages: messages,
      generateMessageId: messageId,
      // Runs on normal finish and on abort (Stop / closed tab); a save failure must never break the stream.
      onEnd: async ({ messages: all }) => {
        const last = all.at(-1);
        const stored = last && last.role === "assistant" ? toStoredMessage(last) : null;
        if (!stored) return;
        try {
          await deps.store.appendMessages(user.id, conversationId, [stored]);
        } catch (err) {
          console.error("[chat] saving the reply failed", err);
        }
      },
    }),
  });
}
