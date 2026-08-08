import { CallCenterWorkspace } from "@/components/call-center-workspace";
import { SanadAgentTabs } from "@/components/sanad-agent-panel";

/** Sanad Egypt agent page (green theme, adds prefix 8 before dialing).
 *  The charity tools sit in tabs NEXT TO the call workspace (not stacked below),
 *  and the workspace stays mounted across tabs so an active call is never lost. */
export default function CallCenterEgyPage() {
  return (
    <SanadAgentTabs>
      <CallCenterWorkspace theme="sanad" brand="sanad" dialPrefix="8" callsPath="/dashboard/call-center-egy" />
    </SanadAgentTabs>
  );
}
