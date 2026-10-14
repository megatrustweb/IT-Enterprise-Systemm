"use client";

import { AccountSettings } from "@/components/account-settings";
import { useLanguage } from "@/context/LanguageContext";

/**
 * Every employee's own account page — reachable from the name card in the header
 * and allowed for all roles, since it only ever touches the signed-in user's own
 * row.
 */
export default function AccountPage() {
  const { language } = useLanguage();
  const isAr = language === "ar";

  return (
    <div className="mx-auto w-full max-w-4xl px-1 py-2">
      <header className="mb-4">
        <h1 className="text-xl font-black text-slate-900">
          {isAr ? "حسابى" : "My account"}
        </h1>
        <p className="mt-1 text-xs font-semibold text-slate-500">
          {isAr
            ? "صورتك الشخصية وباسورد الدخول."
            : "Your picture and your sign-in password."}
        </p>
      </header>

      <AccountSettings />
    </div>
  );
}
