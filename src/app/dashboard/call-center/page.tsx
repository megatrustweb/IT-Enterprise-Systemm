import { redirect } from "next/navigation";

/** The old cards landing is retired — everything lives in the consolidated Call
 *  Center Manager dashboard. Any link to /dashboard/call-center lands there. */
export default function CallCenterSectionPage() {
  redirect("/dashboard/call-center/manager");
}
