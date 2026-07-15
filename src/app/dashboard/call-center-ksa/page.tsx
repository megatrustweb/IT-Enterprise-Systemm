import { CallCenterWorkspace } from "@/components/call-center-workspace";

/**
 * Birdie KSA / UAE agent page — identical to the Sanad page, but dials the
 * number as-is (NO prefix, unlike Sanad which prepends 8).
 */
export default function CallCenterKsaPage() {
  return <CallCenterWorkspace brand="birdie" dialPrefix="" callsPath="/dashboard/call-center-ksa" />;
}
