"use client";

import Link from "next/link";
import {
  ArrowUpRight,
  Activity,
  Building2,
  DatabaseZap,
  FileText,
  Headphones,
  KeyRound,
  MessagesSquare,
  Package,
  PhoneCall,
  Settings,
  ShieldCheck,
  Sparkles,
  UserCog,
  Users2,
  Wallet,
} from "lucide-react";
import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import { useLanguage } from "@/context/LanguageContext";

type IconKey =
  | "assets"
  | "building"
  | "crm"
  | "database"
  | "file"
  | "headphones"
  | "key"
  | "messages"
  | "monitoring"
  | "phone"
  | "shield"
  | "users"
  | "wallet";

export type DepartmentModule = {
  href: string;
  badge: string;
  icon: IconKey;
  title: { ar: string; en: string };
  description: { ar: string; en: string };
  /** Usernames that should NOT see this card. */
  hiddenForUsernames?: string[];
};

type DepartmentSectionPageProps = {
  badge: string;
  title: { ar: string; en: string };
  subtitle: { ar: string; en: string };
  tone: "sky" | "emerald" | "amber" | "blue" | "violet";
  modules: DepartmentModule[];
};

const iconMap = {
  assets: Package,
  building: Building2,
  crm: Settings,
  database: DatabaseZap,
  file: FileText,
  headphones: Headphones,
  key: KeyRound,
  messages: MessagesSquare,
  monitoring: Activity,
  phone: PhoneCall,
  shield: ShieldCheck,
  users: Users2,
  wallet: Wallet,
};

const toneClasses = {
  sky: {
    shell: "border-sky-200 bg-sky-50/80",
    badge: "border-sky-200 bg-sky-100 text-sky-900",
    icon: "border-sky-200 bg-sky-100 text-sky-800",
    card: "hover:border-sky-300 hover:bg-sky-50",
  },
  emerald: {
    shell: "border-emerald-200 bg-emerald-50/80",
    badge: "border-emerald-200 bg-emerald-100 text-emerald-900",
    icon: "border-emerald-200 bg-emerald-100 text-emerald-800",
    card: "hover:border-emerald-300 hover:bg-emerald-50",
  },
  amber: {
    shell: "border-amber-200 bg-amber-50/80",
    badge: "border-amber-200 bg-amber-100 text-amber-950",
    icon: "border-amber-200 bg-amber-100 text-amber-800",
    card: "hover:border-amber-300 hover:bg-amber-50",
  },
  blue: {
    shell: "border-blue-200 bg-blue-50/80",
    badge: "border-blue-200 bg-blue-100 text-blue-900",
    icon: "border-blue-200 bg-blue-100 text-blue-800",
    card: "hover:border-blue-300 hover:bg-blue-50",
  },
  violet: {
    shell: "border-violet-200 bg-violet-50/80",
    badge: "border-violet-200 bg-violet-100 text-violet-900",
    icon: "border-violet-200 bg-violet-100 text-violet-800",
    card: "hover:border-violet-300 hover:bg-violet-50",
  },
};

export function DepartmentSectionPage({
  badge,
  title,
  subtitle,
  tone,
  modules,
}: DepartmentSectionPageProps) {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const classes = toneClasses[tone];

  const [username, setUsername] = useState("");
  useEffect(() => {
    setUsername((localStorage.getItem("ops_matrix_username") || "").toLowerCase());
  }, []);

  const visibleModules = modules.filter(
    (module) => !(username && module.hiddenForUsernames?.includes(username)),
  );

  return (
    <div className="space-y-6" dir={isAr ? "rtl" : "ltr"}>
      <section className={`rounded-3xl border p-7 shadow-[0_22px_60px_rgba(15,23,42,0.09)] ${classes.shell}`}>
        <p className={`mb-4 inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-black uppercase tracking-[0.18em] ${classes.badge}`}>
          <Sparkles className="h-3.5 w-3.5" />
          {badge}
        </p>
        <h1 className="max-w-4xl text-3xl font-black tracking-normal text-slate-950 sm:text-5xl">
          {title[language]}
        </h1>
        <p className="mt-4 max-w-4xl text-base font-semibold leading-8 text-slate-800">
          {subtitle[language]}
        </p>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {visibleModules.map((module, index) => {
          const Icon = iconMap[module.icon];

          return (
            <motion.div
              key={module.href}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.05, duration: 0.25 }}
            >
              <Link
                href={module.href}
                className={`group flex min-h-52 flex-col rounded-2xl border border-slate-200 bg-white/90 p-5 text-slate-950 shadow-[0_18px_42px_rgba(15,23,42,0.07)] transition hover:-translate-y-0.5 ${classes.card}`}
              >
                <div className="flex items-start justify-between gap-4">
                  <span className={`flex h-12 w-12 items-center justify-center rounded-2xl border ${classes.icon}`}>
                    <Icon className="h-6 w-6" />
                  </span>
                  <ArrowUpRight className="h-5 w-5 text-slate-500 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-slate-950" />
                </div>

                <div className="mt-auto pt-7">
                  <p className="mb-2 font-mono text-[11px] font-black uppercase tracking-[0.18em] text-slate-600">
                    {module.badge}
                  </p>
                  <h2 className="text-2xl font-black text-slate-950">
                    {module.title[language]}
                  </h2>
                  <p className="mt-3 text-sm font-semibold leading-7 text-slate-700">
                    {module.description[language]}
                  </p>
                </div>
              </Link>
            </motion.div>
          );
        })}
      </section>
    </div>
  );
}
