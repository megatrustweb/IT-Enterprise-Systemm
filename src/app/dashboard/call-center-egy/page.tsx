import { CallCenterWorkspace } from "@/components/call-center-workspace";

/** Sanad Egypt agent page (green theme, adds prefix 8 before dialing). */
export default function CallCenterEgyPage() {
  return <CallCenterWorkspace theme="sanad" brand="sanad" dialPrefix="8" callsPath="/dashboard/call-center-egy" />;
}
