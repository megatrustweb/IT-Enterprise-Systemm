import { OmnichannelInboxWorkspace } from "@/components/omnichannel-inbox-workspace";
import { AgentViewSwitcher } from "@/components/agent-view-switcher";

/**
 * Agent workspace — the scoped Omnichannel Inbox (the agent's own assigned
 * customers only) with click-to-call. Auto-scopes to the logged-in agent.
 * A switcher flips between WhatsApp and the Calls (call-center) workspace.
 */
export default function AgentDeskPage() {
  return (
    <div className="space-y-3">
      <AgentViewSwitcher current="whatsapp" />
      <OmnichannelInboxWorkspace enableCalling defaultBrand="sanad" />
    </div>
  );
}
