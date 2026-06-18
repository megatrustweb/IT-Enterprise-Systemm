"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  Building2,
  DatabaseZap,
  Headphones,
  Home,
  KeyRound,
  LogOut,
  Package,
  PhoneCall,
  Search,
  Sparkles,
  Users2,
  Wallet,
} from "lucide-react";
import { ReactNode, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { LanguageSwitcher } from "@/components/language-switcher";
import { useLanguage } from "@/context/LanguageContext";
import { supabase } from "@/lib/supabase";

type DashboardShellProps = {
  children: ReactNode;
};

type NavItem = {
  href: string;
  labelKey: string;
  descriptionKey: string;
  icon: React.ComponentType<{ className?: string }>;
  activeClass: string;
  hoverClass: string;
  iconClass: string;
};

const navItemsConfig: NavItem[] = [
  {
    href: "/",
    labelKey: "home",
    descriptionKey: "homeDescription",
    icon: Home,
    activeClass:
      "border-cyan-300/70 bg-cyan-500/15 text-cyan-100 shadow-[0_0_28px_rgba(34,211,238,0.2)]",
    hoverClass: "hover:border-cyan-300/50 hover:bg-cyan-500/10 hover:text-cyan-100",
    iconClass: "text-cyan-300",
  },
  {
    href: "/dashboard/departments",
    labelKey: "departmentsNav",
    descriptionKey: "departmentsDescription",
    icon: Building2,
    activeClass:
      "border-cyan-300/70 bg-cyan-500/15 text-cyan-100 shadow-[0_0_28px_rgba(34,211,238,0.2)]",
    hoverClass: "hover:border-cyan-300/50 hover:bg-cyan-500/10 hover:text-cyan-100",
    iconClass: "text-cyan-300",
  },
  {
    href: "/dashboard/employees",
    labelKey: "employeesNav",
    descriptionKey: "employeesDescription",
    icon: Users2,
    activeClass:
      "border-cyan-300/70 bg-cyan-500/15 text-cyan-100 shadow-[0_0_28px_rgba(34,211,238,0.2)]",
    hoverClass: "hover:border-cyan-300/50 hover:bg-cyan-500/10 hover:text-cyan-100",
    iconClass: "text-cyan-300",
  },
  {
    href: "/dashboard/assets",
    labelKey: "assetsNav",
    descriptionKey: "assetsNavDescription",
    icon: Package,
    activeClass:
      "border-cyan-300/70 bg-cyan-500/15 text-cyan-100 shadow-[0_0_28px_rgba(0,210,255,0.26)]",
    hoverClass: "hover:border-cyan-300/50 hover:bg-cyan-500/10 hover:text-cyan-100",
    iconClass: "text-cyan-300",
  },
  {
    href: "/dashboard/crm",
    labelKey: "searchNav",
    descriptionKey: "searchDescription",
    icon: Search,
    activeClass:
      "border-blue-300/70 bg-blue-500/15 text-blue-100 shadow-[0_0_28px_rgba(59,130,246,0.3)]",
    hoverClass: "hover:border-blue-300/50 hover:bg-blue-500/10 hover:text-blue-100",
    iconClass: "text-blue-300",
  },
  {
    href: "/dashboard/agent",
    labelKey: "agentNav",
    descriptionKey: "agentDescription",
    icon: PhoneCall,
    activeClass:
      "border-emerald-300/70 bg-emerald-500/15 text-emerald-100 shadow-[0_0_28px_rgba(16,185,129,0.32)]",
    hoverClass:
      "hover:border-emerald-300/50 hover:bg-emerald-500/10 hover:text-emerald-100",
    iconClass: "text-emerald-300",
  },
  {
    href: "/dashboard/support",
    labelKey: "supportNav",
    descriptionKey: "supportDescription",
    icon: Headphones,
    activeClass:
      "border-amber-300/70 bg-amber-500/15 text-amber-100 shadow-[0_0_28px_rgba(251,191,36,0.3)]",
    hoverClass:
      "hover:border-amber-300/50 hover:bg-amber-500/10 hover:text-amber-100",
    iconClass: "text-amber-300",
  },
  {
    href: "/dashboard/subscriptions",
    labelKey: "budgetNav",
    descriptionKey: "budgetDescription",
    icon: Wallet,
    activeClass:
      "border-emerald-300/70 bg-emerald-500/15 text-emerald-100 shadow-[0_0_28px_rgba(16,185,129,0.3)]",
    hoverClass:
      "hover:border-emerald-300/50 hover:bg-emerald-500/10 hover:text-emerald-100",
    iconClass: "text-emerald-300",
  },
  {
    href: "/dashboard/monitoring",
    labelKey: "monitoringNav",
    descriptionKey: "monitoringDescription",
    icon: Activity,
    activeClass:
      "border-cyan-300/70 bg-cyan-500/15 text-cyan-100 shadow-[0_0_28px_rgba(34,211,238,0.3)]",
    hoverClass:
      "hover:border-cyan-300/50 hover:bg-cyan-500/10 hover:text-cyan-100",
    iconClass: "text-cyan-300",
  },
  {
    href: "/dashboard/taskedin-migration",
    labelKey: "taskedinMigrationNav",
    descriptionKey: "taskedinMigrationDescription",
    icon: DatabaseZap,
    activeClass:
      "border-violet-300/70 bg-violet-500/15 text-violet-100 shadow-[0_0_28px_rgba(167,139,250,0.3)]",
    hoverClass:
      "hover:border-violet-300/50 hover:bg-violet-500/10 hover:text-violet-100",
    iconClass: "text-violet-300",
  },
  {
    href: "/dashboard/it-access-coordination",
    labelKey: "itAccessCoordinationNav",
    descriptionKey: "itAccessCoordinationDescription",
    icon: KeyRound,
    activeClass:
      "border-cyan-300/70 bg-cyan-500/15 text-cyan-100 shadow-[0_0_28px_rgba(34,211,238,0.28)]",
    hoverClass:
      "hover:border-cyan-300/50 hover:bg-cyan-500/10 hover:text-cyan-100",
    iconClass: "text-cyan-300",
  },
];

export default function DashboardShell({ children }: DashboardShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { t, language } = useLanguage();
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [userRole, setUserRole] = useState<string | null>(null);

  useEffect(() => {
    const hasSession = localStorage.getItem("ops_matrix_auth") === "true";
    const storedRole = localStorage.getItem("user_role");

    if (!hasSession) {
      router.push("/login");
      return;
    }

    setUserRole(storedRole);
    setIsAuthorized(true);
  }, [router]);

  useEffect(() => {
    if (!isAuthorized || userRole !== "employee") return;

    if (pathname !== "/dashboard/support") {
      router.replace("/dashboard/support");
    }
  }, [isAuthorized, pathname, router, userRole]);

  useEffect(() => {
    if (!isAuthorized || userRole !== "it_staff") return;

    const blockedItStaffPaths = [
      "/dashboard/departments",
      "/dashboard/crm",
      "/dashboard/budget",
      "/dashboard/taskedin-migration",
      "/dashboard/it-access-coordination",
    ];

    if (
      pathname === "/" ||
      blockedItStaffPaths.some((path) => pathname.startsWith(path))
    ) {
      router.replace("/dashboard/support");
    }
  }, [isAuthorized, pathname, router, userRole]);

  if (!isAuthorized) return null;
  if (userRole === "employee" && pathname !== "/dashboard/support") return null;
  if (
    userRole === "it_staff" &&
    (pathname === "/" ||
      [
        "/dashboard/departments",
        "/dashboard/crm",
        "/dashboard/budget",
        "/dashboard/taskedin-migration",
        "/dashboard/it-access-coordination",
      ].some((path) => pathname.startsWith(path)))
  ) {
    return null;
  }

  const visibleNavItems =
    userRole === "employee"
      ? navItemsConfig.filter((item) => item.href === "/dashboard/support")
      : userRole === "it_staff"
        ? navItemsConfig.filter((item) =>
            [
              "/dashboard/employees",
              "/dashboard/assets",
              "/dashboard/agent",
              "/dashboard/subscriptions",
              "/dashboard/monitoring",
              "/dashboard/support",
            ].includes(item.href)
          )
      : navItemsConfig;

  const handleLogout = async () => {
    try {
      await supabase.auth.signOut();
    } catch (error) {
      console.error("[DashboardShell] Logout failed", error);
    } finally {
      localStorage.removeItem("ops_matrix_auth");
      localStorage.removeItem("user_role");
      router.push("/login");
    }
  };

  return (
    <main 
      className="min-h-screen bg-transparent text-slate-100" 
      dir={language === "ar" ? "rtl" : "ltr"}
    >
      <div className="mx-auto flex min-h-screen w-full max-w-[1600px] gap-5 p-4 sm:p-6">
        <aside className="glass-panel hidden w-80 rounded-3xl p-6 lg:block">
          <Link
            href="/"
            className="group mb-8 flex items-center gap-3 rounded-2xl border border-white/10 bg-slate-900/35 p-3 transition-all duration-300 hover:border-cyan-300/50 hover:bg-cyan-500/10 hover:shadow-[0_0_24px_rgba(34,211,238,0.18)]"
          >
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-cyan-300/30 bg-slate-950/60 p-2 shadow-[0_0_22px_rgba(34,211,238,0.16)] transition-transform duration-300 group-hover:scale-105">
              <Image
                src="/mega-trust-logo.png"
                alt="MegaTrust Group logo"
                width={36}
                height={36}
                className="h-9 w-9 object-contain"
                priority
              />
            </div>
            <div className="min-w-0">
              <p className="truncate bg-gradient-to-r from-white via-cyan-100 to-slate-300 bg-clip-text text-xl font-black tracking-tight text-transparent">
                MegaMatrix
              </p>
              <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.22em] text-cyan-300/80">
                Ops Center
              </p>
            </div>
          </Link>

          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-500/10 px-3 py-1 text-[11px] text-cyan-200">
            <Sparkles className="h-3.5 w-3.5" />
            {t.platformModules}
          </div>

          <nav className={`space-y-2 ${language === "ar" ? "text-right" : "text-left"}`}>
            {visibleNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`group flex items-center gap-2 rounded-xl border px-3 py-2 text-sm transition-all duration-300 ${
                    isActive
                      ? item.activeClass
                      : `border-white/10 bg-slate-900/35 text-slate-200 ${item.hoverClass}`
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 transition-transform duration-300 group-hover:scale-110 ${item.iconClass}`}
                  />
                  <span className="min-w-0">
                    <span className="block font-medium leading-tight">
                      {item.href === "/dashboard/subscriptions"
                        ? language === "ar"
                          ? "الاشتراكات والفواتير"
                          : "Company Subscriptions"
                        : item.href === "/dashboard/monitoring"
                          ? language === "ar"
                            ? "المراقبة والأنظمة الحية"
                            : "Live Monitoring"
                        : item.href === "/dashboard/taskedin-migration"
                          ? language === "ar"
                            ? "ترحيل بيانات Taskedin"
                            : "Taskedin Migration"
                        : item.href === "/dashboard/it-access-coordination"
                          ? language === "ar"
                            ? "تنسيق صلاحيات IT"
                            : "IT Access coordination"
                        : item.href === "/dashboard/agent"
                          ? language === "ar"
                            ? "الكول سنتر"
                            : "Call Center Workplace"
                          : t[item.labelKey as keyof typeof t]}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-slate-400">
                      {item.href === "/dashboard/taskedin-migration"
                        ? language === "ar"
                          ? "نقل وتدقيق بيانات التشغيل القديمة"
                          : "Migrate and validate legacy operations data"
                        : item.href === "/dashboard/it-access-coordination"
                          ? language === "ar"
                            ? "إدارة ومشاركة كلمات المرور والصلاحيات لفريق IT"
                            : "Secure vault sharing for IT credentials"
                        : item.href === "/dashboard/monitoring"
                          ? language === "ar"
                            ? "مراقبة البنية التحتية ونبض الخدمات"
                            : "Infrastructure and live services pulse"
                          : item.href === "/dashboard/agent"
                            ? language === "ar"
                              ? "مساحة عمل الوكلاء والاتصال بالعملاء"
                              : "Agent leads, notes, and click-to-call"
                            : t[item.descriptionKey as keyof typeof t]}
                    </span>
                  </span>
                </Link>
              );
            })}
          </nav>
        </aside>

        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="w-full"
        >
          <div className="glass-panel mb-5 flex items-center gap-4 rounded-3xl px-4 py-3 sm:px-5">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-cyan-300/25 bg-slate-950/60 p-2 shadow-[0_0_18px_rgba(34,211,238,0.14)]">
                <Image
                  src="/mega-trust-logo.png"
                  alt="MegaTrust Group logo"
                  width={36}
                  height={36}
                  className="h-9 w-9 object-contain"
                  priority
                />
              </div>
              <div className="min-w-0">
                <p className="truncate bg-gradient-to-r from-white via-cyan-100 to-slate-300 bg-clip-text text-lg font-black tracking-tight text-transparent">
                  MegaMatrix
                </p>
                <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-cyan-300/80">
                  Ops Center
                </p>
              </div>
            </div>
            <div className="ms-auto flex items-center gap-3">
              <LanguageSwitcher />
              <button
                type="button"
                onClick={handleLogout}
                title={language === "en" ? "Logout" : "تسجيل الخروج"}
                className="group inline-flex items-center gap-2 rounded-xl border border-slate-800/85 bg-slate-900/50 px-3 py-1.5 text-sm font-medium text-slate-300 shadow-[0_0_15px_rgba(15,23,42,0.25)] backdrop-blur-md transition-all duration-200 hover:-translate-y-0.5 hover:border-rose-500/30 hover:bg-rose-950/20 hover:text-rose-100"
                aria-label={language === "en" ? "Logout" : "تسجيل الخروج"}
              >
                <LogOut className="h-4 w-4 text-slate-400 transition-colors duration-200 group-hover:text-rose-400" />
                <span className="hidden sm:inline">
                  {language === "en" ? "LogOut" : "خروج"}
                </span>
              </button>
            </div>
          </div>
          {children}
        </motion.section>
      </div>
    </main>
  );
}
