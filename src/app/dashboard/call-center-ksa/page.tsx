import { CallCenterWorkspace } from "@/components/call-center-workspace";

/** Birdie KSA agent page (blue theme, no dial prefix). */
export default function CallCenterKsaPage() {
  return <CallCenterWorkspace theme="birdie" brand="birdie" dialPrefix="" callsPath="/dashboard/call-center-ksa" />;
}
