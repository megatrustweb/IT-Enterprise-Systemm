import type { NextRequest } from "next/server";
import { newChatTemplates } from "@/lib/new-chat-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET ?line=<official number key> -> that number's approved templates (lib/new-chat-server.ts). */
export async function GET(request: NextRequest) {
  return newChatTemplates(request);
}
