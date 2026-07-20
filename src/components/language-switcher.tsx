"use client";

import { useLanguage } from "@/context/LanguageContext";

type LanguageSwitcherProps = {
  variant?: "dark" | "light";
};

export function LanguageSwitcher({ variant = "dark" }: LanguageSwitcherProps) {
  const { language, toggleLanguage } = useLanguage();
  const isLight = variant === "light";

  return (
    <button
      type="button"
      onClick={toggleLanguage}
      className={
        isLight
          ? "rounded-xl border border-teal-200/80 bg-white/90 px-3 py-1.5 text-sm font-semibold text-teal-700 shadow-sm transition-all duration-200 hover:scale-105 hover:border-teal-300 hover:text-teal-800"
          : "rounded-xl border border-white/10 bg-slate-900/40 px-3 py-1.5 text-sm font-medium text-cyan-400 shadow-[0_0_15px_rgba(34,211,238,0.1)] backdrop-blur-md transition-all duration-200 hover:scale-105 hover:text-cyan-300"
      }
    >
      {language === "ar" ? "🌐 إنجليزية" : "🌐 Arabic"}
    </button>
  );
}
