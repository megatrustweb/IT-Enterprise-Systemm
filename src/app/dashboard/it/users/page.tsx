"use client";

import Link from "next/link";
import { ArrowUpRight, UserCog } from "lucide-react";
import { motion } from "framer-motion";
import { useLanguage } from "@/context/LanguageContext";
import { itUserProfiles } from "@/lib/it-user-pages";

const usernames = ["m_3002", "m_2030", "m_2031"] as const;

export default function ItUsersPage() {
  const { language } = useLanguage();
  const isAr = language === "ar";

  return (
    <div className="space-y-6" dir={isAr ? "rtl" : "ltr"}>
      <section className="rounded-3xl border border-sky-200 bg-sky-50/85 p-7 shadow-[0_22px_60px_rgba(15,23,42,0.09)]">
        <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-sky-200 bg-white px-3 py-1 font-mono text-xs font-black uppercase tracking-[0.18em] text-sky-900">
          <UserCog className="h-3.5 w-3.5" />
          IT USER PAGES
        </p>
        <h1 className="text-3xl font-black text-slate-950 sm:text-5xl">
          {isAr ? "صفحات IT حسب اليوزر" : "IT Pages By Username"}
        </h1>
        <p className="mt-4 max-w-4xl text-base font-semibold leading-8 text-slate-800">
          {isAr
            ? "اختار اليوزر المطلوب لفتح صفحة مستقلة بالصفحات والصلاحيات المتاحة له داخل قسم IT."
            : "Choose a username to open an independent workspace with the pages and permissions available for that IT user."}
        </p>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        {usernames.map((username, index) => {
          const profile = itUserProfiles[username];

          return (
            <motion.div
              key={username}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.06, duration: 0.25 }}
            >
              <Link
                href={`/dashboard/it/users/${username}`}
                className="group flex min-h-60 flex-col rounded-2xl border border-slate-200 bg-white/90 p-6 text-slate-950 shadow-[0_18px_42px_rgba(15,23,42,0.07)] transition hover:-translate-y-0.5 hover:border-sky-300 hover:bg-sky-50"
              >
                <div className="flex items-start justify-between gap-4">
                  <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-sky-200 bg-sky-100 text-sky-800">
                    <UserCog className="h-7 w-7" />
                  </span>
                  <ArrowUpRight className="h-5 w-5 text-slate-500 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-slate-950" />
                </div>

                <div className="mt-auto pt-8">
                  <p className="mb-3 font-mono text-xs font-black uppercase tracking-[0.2em] text-sky-800">
                    {username}
                  </p>
                  <h2 className="text-3xl font-black text-slate-950">
                    {isAr ? profile.arTitle : profile.title}
                  </h2>
                  <p className="mt-3 text-sm font-semibold leading-7 text-slate-700">
                    {isAr ? profile.arDescription : profile.description}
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
