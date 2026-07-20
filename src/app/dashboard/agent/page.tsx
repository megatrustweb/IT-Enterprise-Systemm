import { redirect } from "next/navigation";

/**
 * Old Birdie/KSA agent console — retired.
 * Replaced by the themed call-center workspace at /dashboard/call-center-ksa.
 * Kept as a redirect so existing nav links / bookmarks keep working.
 */
export default function AgentPage() {
  redirect("/dashboard/call-center-ksa");
}
