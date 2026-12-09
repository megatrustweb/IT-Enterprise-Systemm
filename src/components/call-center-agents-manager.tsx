"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BadgeCheck,
  Check,
  Copy,
  KeyRound,
  Loader2,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  UserCheck,
  UserPlus,
  Users2,
  X,
} from "lucide-react";
import { deriveUsernameFromEmail } from "@/lib/agent-username";
import { SUPPORT_DEPARTMENT_PATTERN } from "@/lib/whatsapp-support";
import { useLanguage } from "@/context/LanguageContext";

type Brand = "sanad" | "birdie" | "melsya" | "uae";
type Role = "agent" | "supervisor" | "manager";
type Team = "call_center" | "moderation" | "birdie_support";

/** Teams that chat only — no calls, so no SIP extension to assign. */
const CHAT_ONLY_TEAMS: Team[] = ["moderation", "birdie_support"];

type AgentRecord = {
  username: string;
  display_name: string;
  email: string | null;
  brand: Brand | null;
  team: Team | null;
  region: string | null;
  sip_extension: string | null;
  suitecrm_user_id: string | null;
  role: Role;
  status: "active" | "paused";
};

type DepartmentRow = { id: number; name: string };

type EmployeeMatch = {
  id: number | string;
  full_name: string;
  username: string;
  email: string;
};

type EmployeeRow = {
  id: number | string;
  full_name?: string | null;
  username?: string | null;
  emails?: unknown;
};

type Credentials = { username: string; password: string; sip_extension: string | null };

function pickCompanyEmail(emails: unknown): string {
  if (!Array.isArray(emails)) return "";
  const rows = emails as Array<{ type?: string; value?: string }>;
  const company = rows.find((row) => row?.type === "company");
  return String((company || rows[0])?.value || "");
}

const brandMeta: Record<Brand, { ar: string; en: string; flag: string; badge: string }> = {
  sanad: { ar: "سند - مصر", en: "Sanad - Egypt", flag: "🇪🇬", badge: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  birdie: { ar: "بيردي - السعودية", en: "Birdie - KSA", flag: "🇸🇦", badge: "border-sky-200 bg-sky-50 text-sky-700" },
  melsya: { ar: "ميليسا", en: "Melsya", flag: "💜", badge: "border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700" },
  uae: { ar: "الإمارات", en: "UAE", flag: "🇦🇪", badge: "border-amber-200 bg-amber-50 text-amber-700" },
};

export function CallCenterAgentsManager() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);

  const [agents, setAgents] = useState<AgentRecord[]>([]);
  const [departments, setDepartments] = useState<DepartmentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Credentials | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  // Inline editing of each agent's SuiteCRM user id.
  const [crmIdDrafts, setCrmIdDrafts] = useState<Record<string, string>>({});
  const [savingCrmId, setSavingCrmId] = useState<string | null>(null);
  // Inline editing of each agent's product line (brand).
  const [savingBrand, setSavingBrand] = useState<string | null>(null);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [brand, setBrand] = useState<Brand>("sanad");
  const [team, setTeam] = useState<Team>("call_center");
  const [sipExtension, setSipExtension] = useState("");
  const [products, setProducts] = useState<string[]>([]);
  const [suggestingExt, setSuggestingExt] = useState(false);
  const [role, setRole] = useState<Role>("agent");
  const [departmentId, setDepartmentId] = useState<string>("");

  // DEDUP: live lookup against the employees table.
  const [selectedEmployee, setSelectedEmployee] = useState<EmployeeMatch | null>(null);
  const [nameMatches, setNameMatches] = useState<EmployeeMatch[]>([]);
  const [showNameMatches, setShowNameMatches] = useState(false);
  const [emailMatch, setEmailMatch] = useState<EmployeeMatch | null>(null);

  const previewUsername = useMemo(() => deriveUsernameFromEmail(email), [email]);

  // Auto-suggest the next free SIP extension (manager needn't hunt for one).
  const suggestExtension = useCallback(async () => {
    setSuggestingExt(true);
    try {
      const r = await fetch("/api/call-center/next-extension");
      const j = await r.json();
      if (j.ok && j.extension) setSipExtension(String(j.extension));
    } catch { /* ignore */ } finally { setSuggestingExt(false); }
  }, []);
  useEffect(() => {
    if (!CHAT_ONLY_TEAMS.includes(team) && !sipExtension) void suggestExtension();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [team]);

  const PRODUCT_OPTIONS: Array<{ id: string; ar: string; en: string }> = [
    { id: "birdie", ar: "بيردي", en: "Birdie" },
    { id: "melsya", ar: "ميليسا", en: "Melsya" },
    { id: "mismon", ar: "ميس مون", en: "Mismon" },
    { id: "iboria", ar: "إيبوريا", en: "Iboria" },
  ];
  const toggleProduct = (id: string) =>
    setProducts((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]));

  const mapEmployeeRow = useCallback(
    (row: EmployeeRow): EmployeeMatch => ({
      id: row.id,
      full_name: String(row.full_name || "").trim(),
      username: String(row.username || "").trim(),
      email: pickCompanyEmail(row.emails),
    }),
    [],
  );

  // Search employees by name/username as the admin types.
  useEffect(() => {
    if (selectedEmployee) return;
    const q = fullName.trim();
    if (q.length < 2) {
      setNameMatches([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      let data: EmployeeRow[] = [];
      try {
        const res = await fetch(`/api/employees?resource=search&q=${encodeURIComponent(q)}`);
        const payload = await res.json().catch(() => null);
        if (res.ok && payload?.ok) data = (payload.employees as EmployeeRow[]) || [];
      } catch {
        data = [];
      }
      setNameMatches((data || []).map(mapEmployeeRow));
      setShowNameMatches(true);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [fullName, selectedEmployee, mapEmployeeRow]);

  // Detect an already-registered email (exact match inside emails jsonb).
  useEffect(() => {
    if (selectedEmployee) return;
    const value = email.trim();
    if (!value.includes("@") || !value.includes(".")) {
      setEmailMatch(null);
      return;
    }
    const timer = window.setTimeout(async () => {
      let data: EmployeeRow | null = null;
      try {
        const res = await fetch(`/api/employees?resource=email-match&email=${encodeURIComponent(value)}`);
        const payload = await res.json().catch(() => null);
        if (res.ok && payload?.ok) data = (payload.employee as EmployeeRow) || null;
      } catch {
        data = null;
      }
      setEmailMatch(data ? mapEmployeeRow(data) : null);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [email, selectedEmployee, mapEmployeeRow]);

  function selectEmployee(match: EmployeeMatch) {
    setSelectedEmployee(match);
    setFullName(match.full_name);
    if (match.email) setEmail(match.email);
    setNameMatches([]);
    setShowNameMatches(false);
    setEmailMatch(null);
    setError("");
  }

  function clearSelection() {
    setSelectedEmployee(null);
  }

  const loadAgents = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/call-center/agents");
      const json = await res.json();
      // Birdie Tech Support AND Moderation are independent departments, managed
      // from their own pages — never listed or edited from the call-center manager.
      if (json.ok) setAgents((json.agents || []).filter((a: AgentRecord) => a.team !== "birdie_support" && a.team !== "moderation"));
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, []);

  async function handleChangeBrand(username: string, newBrand: Brand) {
    setSavingBrand(username);
    setError("");
    try {
      const res = await fetch("/api/call-center/agents", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, brand: newBrand }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.message || "Update failed");
      setAgents((prev) =>
        prev.map((a) =>
          a.username === username
            ? { ...a, brand: newBrand, region: json.agent?.region ?? a.region }
            : a,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setSavingBrand(null);
    }
  }

  async function handleSaveCrmId(username: string) {
    const value = (crmIdDrafts[username] ?? "").trim();
    setSavingCrmId(username);
    setError("");
    try {
      const res = await fetch("/api/call-center/agents", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, suitecrm_user_id: value || null }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.message || "Update failed");
      setAgents((prev) =>
        prev.map((a) => (a.username === username ? { ...a, suitecrm_user_id: value || null } : a)),
      );
      setCrmIdDrafts((prev) => {
        const next = { ...prev };
        delete next[username];
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setSavingCrmId(null);
    }
  }

  useEffect(() => {
    loadAgents();
    fetch("/api/departments")
      .then((r) => r.json())
      .then((payload) => {
        if (payload?.ok && payload.departments) {
          setDepartments(payload.departments as DepartmentRow[]);
        }
      })
      .catch(() => {});
  }, [loadAgents]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setResult(null);

    if (!fullName.trim()) {
      setError(t("اكتب اسم الموظف", "Enter the employee name"));
      return;
    }
    if (!selectedEmployee && !previewUsername) {
      setError(t("الإيميل لازم يكون فيه رقم (مثلاً megatrust1234@gmail.com)", "Email must contain a number (e.g. megatrust1234@gmail.com)"));
      return;
    }
    if (!CHAT_ONLY_TEAMS.includes(team) && !sipExtension.trim()) {
      setError(t("اكتب رقم الـ extension", "Enter the SIP extension"));
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/call-center/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: fullName.trim(),
          email: email.trim(),
          username: selectedEmployee?.username || undefined,
          brand,
          products,
          team,
          sip_extension: sipExtension.trim(),
          role,
          department_id: departmentId || null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.message || t("فشل إنشاء الموظف", "Failed to create the agent"));
        return;
      }
      setResult(json.credentials);
      setFullName("");
      setEmail("");
      setSipExtension("");
      setProducts([]);
      setSelectedEmployee(null);
      setEmailMatch(null);
      await loadAgents();
      if (!CHAT_ONLY_TEAMS.includes(team)) void suggestExtension();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("خطأ غير متوقع", "Unexpected error"));
    } finally {
      setSubmitting(false);
    }
  }

  function copy(label: string, value: string) {
    navigator.clipboard?.writeText(value);
    setCopied(label);
    window.setTimeout(() => setCopied(null), 1500);
  }

  return (
    <div className="space-y-6" dir={isAr ? "rtl" : "ltr"}>
      {/* Header */}
      <section className="rounded-3xl border border-violet-200 bg-violet-50/80 p-6 shadow-[0_22px_60px_rgba(15,23,42,0.09)]">
        <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-violet-200 bg-violet-100 px-3 py-1 text-xs font-black uppercase tracking-[0.18em] text-violet-900">
          <Sparkles className="h-3.5 w-3.5" />
          AGENTS
        </p>
        <h1 className="text-3xl font-black tracking-normal text-slate-950 sm:text-4xl">
          {t("إدارة موظفي الكول سنتر", "Call-Center Agents")}
        </h1>
        <p className="mt-3 max-w-3xl text-sm font-semibold leading-7 text-slate-700">
          {t(
            "أضف موظف جديد بالاسم والإيميل والرقم — والنظام يولّد اليوزر والباسورد تلقائياً ويربطه فوراً بالكول سنتر وصندوق الواتساب.",
            "Add an agent by name, email and extension — the system auto-generates the username & password and wires them instantly into the call center and the inbox.",
          )}
        </p>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        {/* -------- Add form -------- */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_18px_42px_rgba(15,23,42,0.07)]">
          <h2 className="mb-4 flex items-center gap-2 text-lg font-black text-slate-900">
            <UserPlus className="h-5 w-5 text-violet-600" />
            {t("إضافة موظف جديد", "Add new agent")}
          </h2>

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Existing-employee banner */}
            {selectedEmployee && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5">
                <span className="flex items-center gap-2 text-sm font-bold text-emerald-800">
                  <UserCheck className="h-4 w-4" />
                  {t("موظف مسجّل بالفعل:", "Already registered:")} {selectedEmployee.full_name}
                  <span className="font-mono text-xs text-emerald-600">({selectedEmployee.username})</span>
                </span>
                <button type="button" onClick={clearSelection} className="rounded-lg p-1 text-emerald-600 hover:bg-emerald-100" title={t("إلغاء واستخدام موظف جديد", "Clear / new employee")}>
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            <Field label={t("اسم الموظف", "Full name")}>
              <div className="relative">
                <input
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    if (selectedEmployee) setSelectedEmployee(null);
                  }}
                  onFocus={() => setShowNameMatches(true)}
                  placeholder={t("ابحث أو اكتب اسم جديد...", "Search or type a new name...")}
                  autoComplete="off"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-violet-300 focus:bg-white"
                />
                {!selectedEmployee && showNameMatches && nameMatches.length > 0 && (
                  <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
                    <p className="flex items-center gap-1.5 border-b border-slate-100 px-3 py-1.5 text-[11px] font-bold text-slate-400">
                      <Search className="h-3 w-3" />
                      {t("موظفون مسجّلون — اختر لتفادي التكرار", "Registered employees — pick to avoid duplicates")}
                    </p>
                    {nameMatches.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => selectEmployee(m)}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-start hover:bg-violet-50"
                      >
                        <span className="text-sm font-bold text-slate-800">{m.full_name || m.username}</span>
                        <span className="font-mono text-xs text-slate-400">{m.username}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </Field>

            <Field label={t("إيميل الجيميل", "Gmail address")}>
              <input
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (selectedEmployee) setSelectedEmployee(null);
                }}
                placeholder="megatrust1234@gmail.com"
                dir="ltr"
                autoComplete="off"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-violet-300 focus:bg-white"
              />
              {!selectedEmployee && emailMatch && (
                <button
                  type="button"
                  onClick={() => selectEmployee(emailMatch)}
                  className="mt-1.5 flex w-full items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-start text-xs font-bold text-amber-800 hover:bg-amber-100"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  {t("الإيميل مسجّل لـ", "Email registered to")} {emailMatch.full_name} — {t("اضغط للاستخدام", "click to use")}
                </button>
              )}
              {!selectedEmployee && email && (
                <p className="mt-1.5 text-xs font-bold text-slate-500">
                  {t("اليوزر المتوقّع:", "Username will be:")}{" "}
                  <span className={previewUsername ? "text-violet-700" : "text-rose-500"}>
                    {previewUsername || t("محتاج رقم في الإيميل", "needs a number in the email")}
                  </span>
                </p>
              )}
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label={t("القسم / الفريق", "Team")}>
                <select
                  value={team}
                  onChange={(e) => {
                    const v = e.target.value as Team;
                    setTeam(v);
                    // Keep the department in sync with the team.
                    if (v === "moderation") {
                      const mod = departments.find((d) => /moderation|موديريشن/i.test(d.name));
                      if (mod) setDepartmentId(String(mod.id));
                    } else if (v === "birdie_support") {
                      const sup = departments.find((d) => SUPPORT_DEPARTMENT_PATTERN.test(d.name));
                      if (sup) setDepartmentId(String(sup.id));
                    }
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-violet-300 focus:bg-white"
                >
                  <option value="call_center">{t("📞 كول سنتر", "📞 Call Center")}</option>
                  {/* Moderation and Birdie Tech Support are independent
                      departments, each managed from its own page — not here. */}
                </select>
              </Field>

              <Field label={t("الدولة / الخط", "Country / Line")}>
                <select
                  value={brand}
                  onChange={(e) => setBrand(e.target.value as Brand)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-violet-300 focus:bg-white"
                >
                  {(Object.keys(brandMeta) as Brand[]).map((b) => (
                    <option key={b} value={b}>
                      {brandMeta[b].flag} {t(brandMeta[b].ar, brandMeta[b].en)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            {!CHAT_ONLY_TEAMS.includes(team) && (
              <Field label={t("رقم الـ Extension (تلقائي)", "SIP extension (auto)")}>
                <div className="flex items-center gap-2">
                  <input
                    value={sipExtension}
                    onChange={(e) => setSipExtension(e.target.value.replace(/[^\d*#]/g, ""))}
                    placeholder="1015"
                    dir="ltr"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-violet-300 focus:bg-white"
                  />
                  <button type="button" onClick={() => void suggestExtension()} disabled={suggestingExt}
                    className="shrink-0 rounded-xl border border-violet-200 bg-white px-3 py-2.5 text-xs font-bold text-violet-700 hover:bg-violet-50 disabled:opacity-60">
                    {suggestingExt ? "…" : t("اقترح فاضية", "Suggest free")}
                  </button>
                </div>
              </Field>
            )}

            {/* Products the agent handles (multi-select) */}
            {team === "call_center" && (
              <Field label={t("المنتجات (ممكن أكتر من واحد)", "Products (multi)")}>
                <div className="flex flex-wrap gap-2">
                  {PRODUCT_OPTIONS.map((p) => {
                    const on = products.includes(p.id);
                    return (
                      <button key={p.id} type="button" onClick={() => toggleProduct(p.id)}
                        className={`rounded-xl border px-3 py-1.5 text-sm font-bold transition ${on ? "border-violet-400 bg-violet-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>
                        {on ? "✓ " : ""}{t(p.ar, p.en)}
                      </button>
                    );
                  })}
                </div>
              </Field>
            )}

            <div className="grid grid-cols-2 gap-3">
              <Field label={t("الدور", "Role")}>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as Role)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-violet-300 focus:bg-white"
                >
                  <option value="agent">{t("موظف", "Agent")}</option>
                  <option value="supervisor">{t("مشرف", "Supervisor")}</option>
                  <option value="manager">{t("مدير", "Manager")}</option>
                </select>
              </Field>

              <Field label={t("القسم", "Department")}>
                <select
                  value={departmentId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setDepartmentId(id);
                    // The department decides the team, mirroring the API.
                    const dept = departments.find((d) => String(d.id) === id);
                    if (dept && SUPPORT_DEPARTMENT_PATTERN.test(dept.name)) setTeam("birdie_support");
                    else if (dept && /moderation|موديريشن/i.test(dept.name)) setTeam("moderation");
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-violet-300 focus:bg-white"
                >
                  <option value="">{t("— اختر —", "— select —")}</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <p className="text-xs font-medium text-slate-400">
              {selectedEmployee
                ? t(
                    "موظف مسجّل — هيتم إعادة استخدام حسابه بدون تكرار. الباسورد الحالي بدون تغيير.",
                    "Registered employee — its login will be reused (no duplicate). Existing password unchanged.",
                  )
                : t(
                    "القسم مطلوب لإنشاء حساب دخول لموظف جديد. الباسورد الافتراضي: megatrust2026",
                    "Department is required to create a new employee login. Default password: megatrust2026",
                  )}
            </p>

            {error && (
              <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 py-3 text-sm font-black text-white transition hover:bg-violet-700 disabled:opacity-50"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              {t("إنشاء الموظف تلقائياً", "Create agent automatically")}
            </button>
          </form>

          {/* credentials result */}
          {result && (
            <div className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
              <p className="mb-3 flex items-center gap-2 text-sm font-black text-emerald-800">
                <BadgeCheck className="h-4.5 w-4.5" />
                {t("تم الإنشاء! سلّم البيانات دي للموظف", "Created! Hand these over to the agent")}
              </p>
              <CredRow icon={<Users2 className="h-4 w-4" />} label={t("اليوزر", "Username")} value={result.username} onCopy={() => copy("u", result.username)} copied={copied === "u"} />
              <CredRow icon={<KeyRound className="h-4 w-4" />} label={t("الباسورد", "Password")} value={result.password} onCopy={() => copy("p", result.password)} copied={copied === "p"} />
              {result.sip_extension && (
                <CredRow icon={<Phone className="h-4 w-4" />} label="Extension" value={result.sip_extension} onCopy={() => copy("e", result.sip_extension!)} copied={copied === "e"} />
              )}
            </div>
          )}
        </section>

        {/* -------- Agents list -------- */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_18px_42px_rgba(15,23,42,0.07)]">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-black text-slate-900">
              <Users2 className="h-5 w-5 text-violet-600" />
              {t("الموظفون الحاليون", "Current agents")}
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-500">{agents.length}</span>
            </h2>
            <button onClick={loadAgents} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>

          {loading ? (
            <div className="flex justify-center py-12 text-slate-400">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          ) : agents.length === 0 ? (
            <p className="py-12 text-center text-sm font-semibold text-slate-400">
              {t("لا يوجد موظفون بعد", "No agents yet")}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-[11px] font-black uppercase tracking-wide text-slate-400">
                    <th className="py-2 text-start">{t("الموظف", "Agent")}</th>
                    <th className="py-2 text-start">{t("اليوزر", "User")}</th>
                    <th className="py-2 text-start">{t("الخط", "Line")}</th>
                    <th className="py-2 text-start">Ext</th>
                    <th className="py-2 text-start">SuiteCRM ID</th>
                    <th className="py-2 text-start">{t("الحالة", "Status")}</th>
                  </tr>
                </thead>
                <tbody>
                  {agents.map((a) => (
                    <tr key={a.username} className="border-b border-slate-50">
                      <td className="py-2.5 font-bold text-slate-800">
                        <span className="flex items-center gap-1.5">
                          {a.display_name}
                          {a.team === "moderation" && (
                            <span className="rounded-full bg-violet-100 px-1.5 py-0.5 text-[9px] font-black text-violet-700">
                              {t("موديريشن", "MODERATION")}
                            </span>
                          )}
                          {a.team === "birdie_support" && (
                            <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[9px] font-black text-emerald-700">
                              {t("دعم فني", "TECH SUPPORT")}
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="py-2.5 font-mono text-xs text-slate-500">{a.username}</td>
                      <td className="py-2.5">
                        <div className="flex items-center gap-1.5">
                          <select
                            value={a.brand ?? ""}
                            onChange={(e) => void handleChangeBrand(a.username, e.target.value as Brand)}
                            disabled={savingBrand === a.username}
                            title={t("غيّر خط الموظف (بيتحدّث في الداتا بيز ويتبعه رقم الواتس والاتصال)", "Change the agent's line (saved to DB; WhatsApp number & call routing follow)")}
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 outline-none transition focus:border-violet-400 disabled:opacity-50"
                          >
                            <option value="" disabled>—</option>
                            <option value="sanad">🇪🇬 {t("سند", "Sanad")}</option>
                            <option value="birdie">🇸🇦 Birdie</option>
                            <option value="melsya">💜 Melsya</option>
                            <option value="uae">🇦🇪 {t("الإمارات", "UAE")}</option>
                          </select>
                          {savingBrand === a.username && <Loader2 className="h-3 w-3 animate-spin text-slate-400" />}
                        </div>
                      </td>
                      <td className="py-2.5 font-mono text-xs text-slate-600">{a.sip_extension || "—"}</td>
                      <td className="py-2.5">
                        {(() => {
                          const draft = crmIdDrafts[a.username] ?? (a.suitecrm_user_id || "");
                          const dirty = draft.trim() !== (a.suitecrm_user_id || "");
                          return (
                            <div className="flex items-center gap-1.5">
                              <input
                                value={draft}
                                onChange={(e) =>
                                  setCrmIdDrafts((prev) => ({ ...prev, [a.username]: e.target.value }))
                                }
                                placeholder={t("SuiteCRM user id", "SuiteCRM user id")}
                                dir="ltr"
                                className="w-44 rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-700 outline-none transition focus:border-emerald-400"
                              />
                              <button
                                type="button"
                                onClick={() => void handleSaveCrmId(a.username)}
                                disabled={!dirty || savingCrmId === a.username}
                                className="shrink-0 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                {savingCrmId === a.username ? "..." : t("حفظ", "Save")}
                              </button>
                            </div>
                          );
                        })()}
                      </td>
                      <td className="py-2.5">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold ${a.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                          {a.status === "active" ? t("نشط", "Active") : t("موقوف", "Paused")}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-black uppercase tracking-wide text-slate-500">{label}</span>
      {children}
    </label>
  );
}

function CredRow({
  icon,
  label,
  value,
  onCopy,
  copied,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  onCopy: () => void;
  copied: boolean;
}) {
  return (
    <div className="mb-2 flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-white px-3 py-2">
      <span className="flex items-center gap-2 text-xs font-bold text-slate-500">{icon}{label}</span>
      <div className="flex items-center gap-2">
        <span dir="ltr" className="font-mono text-sm font-black text-slate-800">{value}</span>
        <button onClick={onCopy} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-violet-600">
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  );
}
