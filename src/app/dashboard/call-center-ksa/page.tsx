import { CallCenterWorkspace } from "@/components/call-center-workspace";

/** Birdie KSA agent page (blue theme). Outbound dial prefix "0": the agent types
 *  the local number (e.g. 0573625009) and it goes to the PBX as 00573625009 — the
 *  KSA gateway route ("005XXXXXXXX"). */
export default function CallCenterKsaPage() {
  return <CallCenterWorkspace theme="birdie" brand="birdie" dialPrefix="0" callsPath="/dashboard/call-center-ksa" />;
}
