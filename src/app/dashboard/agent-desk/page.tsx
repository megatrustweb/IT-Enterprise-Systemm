import { OmnichannelInboxWorkspace } from "@/components/omnichannel-inbox-workspace";

/**
 * Agent workspace — the scoped Omnichannel Inbox (the agent's own assigned
 * customers only) with click-to-call. Auto-scopes to the logged-in agent.
 * Reused by every Sanad agent.
 */
export default function AgentDeskPage() {
  return <OmnichannelInboxWorkspace enableCalling defaultBrand="sanad" />;
}
