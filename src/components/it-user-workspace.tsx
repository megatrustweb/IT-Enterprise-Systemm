"use client";

import Link from "next/link";
import { ArrowLeft, ArrowUpRight, UserCog } from "lucide-react";
import { motion } from "framer-motion";
import { useLanguage } from "@/context/LanguageContext";
import { itUserProfiles, type ItUsername } from "@/lib/it-user-pages";

type ItUserWorkspaceProps = {
  username: ItUsername;
};

export function ItUserWorkspace({ username }: ItUserWorkspaceProps) {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const profile = itUserProfiles[username];

  return (
    <div className="space-y-6" dir={isAr ? "rtl" : "ltr"}>
      <Link
        href="/dashboard/it/users"
        className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white/90 px-4 py-2 text-sm font-black text-slate-800 shadow-sm transition hover:border-sky-300 hover:bg-sky-50"
      >
        <ArrowLeft className={`h-4 w-4 ${isAr ? "rotate-180" : ""}`} />
        {isAr ? "رجوع ليوزرات IT" : "Back to IT users"}
      </Link>

      <section className="rounded-3xl border border-sky-200 bg-sky-50/85 p-7 shadow-[0_22px_60px_rgba(15,23,42,0.09)]">
        <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-sky-200 bg-white px-3 py-1 font-mono text-xs font-black uppercase tracking-[0.18em] text-sky-900">
          <UserCog className="h-3.5 w-3.5" />
          {profile.username}
        </p>
        <h1 className="text-3xl font-black text-slate-950 sm:text-5xl">
          {isAr ? profile.arTitle : profile.title}
        </h1>
        <p className="mt-4 max-w-4xl text-base font-semibold leading-8 text-slate-800">
          {isAr ? profile.arDescription : profile.description}
        </p>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {profile.modules.map((module, index) => {
          const Icon = module.icon;

          return (
            <motion.div
              key={module.href}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.05, duration: 0.25 }}
            >
              <Link
                href={module.href}
                className="group flex min-h-48 flex-col rounded-2xl border border-slate-200 bg-white/90 p-5 text-slate-950 shadow-[0_18px_42px_rgba(15,23,42,0.07)] transition hover:-translate-y-0.5 hover:border-sky-300 hover:bg-sky-50"
              >
                <div className="flex items-start justify-between gap-4">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-sky-200 bg-sky-100 text-sky-800">
                    <Icon className="h-6 w-6" />
                  </span>
                  <ArrowUpRight className="h-5 w-5 text-slate-500 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-slate-950" />
                </div>
                <div className="mt-auto pt-7">
                  <h2 className="text-2xl font-black text-slate-950">
                    {isAr ? module.arTitle : module.title}
                  </h2>
                  <p className="mt-3 text-sm font-semibold leading-7 text-slate-700">
                    {isAr ? module.arDescription : module.description}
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
