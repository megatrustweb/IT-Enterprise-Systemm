import { CallCenterWorkspace } from "@/components/call-center-workspace";

/**
 * Melsya agent page (purple theme, no dial prefix).
 * WhatsApp/PBX brand is a placeholder until Melsya gets its own number.
 */
export default function CallCenterMelsyaPage() {
  return <CallCenterWorkspace theme="melsya" brand="birdie" dialPrefix="" callsPath="/dashboard/call-center-melsya" />;
}
