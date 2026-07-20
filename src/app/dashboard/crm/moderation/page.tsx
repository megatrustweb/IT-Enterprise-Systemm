import { redirect } from "next/navigation";

// The Moderation workspace lives at /dashboard/moderation.
export default function CrmModerationRedirect() {
  redirect("/dashboard/moderation");
}
