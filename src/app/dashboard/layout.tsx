import { ReactNode } from "react";
import DashboardShell from "../../components/dashboard-shell";
import { GlobalWhatsAppNotifier } from "@/components/GlobalWhatsAppNotifier";

type DashboardLayoutProps = {
  children: ReactNode;
};

export default function DashboardLayout({ children }: DashboardLayoutProps) {
  return (
    <>
      <DashboardShell>{children}</DashboardShell>
      <GlobalWhatsAppNotifier />
    </>
  );
}
