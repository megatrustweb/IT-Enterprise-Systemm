import type { NextRequest } from "next/server";
import { newChatCheck, newChatSend } from "@/lib/new-chat-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Start a conversation with a number that is not in my chats (the phone app's search).
 * GET ?phone= -> who has this customer + the lines I may use; POST -> send the first message.
 * All rules live in lib/new-chat-server.ts.
 */
export async function GET(request: NextRequest) {
  return newChatCheck(request);
}

export async function POST(request: NextRequest) {
  return newChatSend(request);
}
