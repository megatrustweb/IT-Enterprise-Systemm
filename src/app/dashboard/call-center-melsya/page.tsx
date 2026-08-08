import { CallCenterWorkspace } from "@/components/call-center-workspace";

/**
 * Melsya agent page (purple theme). Same KSA gateway as Birdie: dial prefix "0"
 * so a typed 0573625009 goes to the PBX as 00573625009 ("005XXXXXXXX" route).
 * WhatsApp/PBX brand is a placeholder until Melsya gets its own number.
 */
export default function CallCenterMelsyaPage() {
  return <CallCenterWorkspace theme="melsya" brand="birdie" dialPrefix="0" callsPath="/dashboard/call-center-melsya" />;
}
