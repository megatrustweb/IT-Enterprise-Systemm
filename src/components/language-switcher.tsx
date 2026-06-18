"use client";

import { useLanguage } from "@/context/LanguageContext";

export function LanguageSwitcher() {
  const { language, toggleLanguage } = useLanguage();

  return (
    <button
      type="button"
      onClick={toggleLanguage}
      className="rounded-xl border border-white/10 bg-slate-900/40 px-3 py-1.5 text-sm font-medium text-cyan-400 shadow-[0_0_15px_rgba(34,211,238,0.1)] backdrop-blur-md transition-all duration-200 hover:scale-105 hover:text-cyan-300"
    >
      {language === "ar" ? "🌐 English" : "🌐 العربية"}
    </button>
  );
}
