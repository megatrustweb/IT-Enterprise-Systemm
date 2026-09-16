"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { useLanguage } from "@/context/LanguageContext";

/* ------------------------------------------------------------------ */
/*  Admin-only User Management (bilingual AR/EN)                       */
/*  List every operational user (call_center_agents), edit what each   */
/*  one can see, change role/team/brand, suspend/re-activate, or       */
/*  create a new user. All access changes are admin-gated server-side. */
/* ------------------------------------------------------------------ */

type Agent = {
  username: string;
  display_name: string | null;
  team: string | null;
  brand: string | null;
  role: string | null;
  status: string | null;
  allowed_paths: string[];
  sip_extension: string | null;
};

// Catalog of grantable pages. Extra paths a user already has that aren't listed
// here are preserved untouched when saving.
const PAGES: { path: string; ar: string; en: string }[] = [
  { path: "/dashboard/crm/omnichannel-inbox", ar: "ميجا شات — صندوق الوارد", en: "MegaChat — Inbox" },
  { path: "/dashboard/agent-desk", ar: "مكتب الأجنت", en: "Agent Desk" },
  { path: "/dashboard/call-center-ksa", ar: "كول سنتر السعودية (بيردي)", en: "KSA Call Center (Birdie)" },
  { path: "/dashboard/call-center-egy", ar: "كول سنتر مصر (سند)", en: "Egypt Call Center (Sanad)" },
  { path: "/dashboard/agent", ar: "أجنت بيردي", en: "Birdie Agent" },
  { path: "/dashboard/agent-crm", ar: "CRM الأجنت (Odoo)", en: "Agent CRM (Odoo)" },
  { path: "/dashboard/moderation", ar: "الموديريشن (مبيعات واتساب)", en: "Moderation (WhatsApp Sales)" },
  { path: "/dashboard/birdie-support", ar: "دعم بيردي الفني", en: "Birdie Tech Support" },
  { path: "/dashboard/call-center", ar: "الكول سنتر", en: "Call Center" },
  { path: "/dashboard/call-center/manager", ar: "لوحة مدير الكول سنتر", en: "Call Center Manager" },
  { path: "/dashboard/crm", ar: "بوابة CRM", en: "CRM Gateway" },
  { path: "/dashboard/crm/manage", ar: "تحكم CRM كامل", en: "Full CRM Control" },
  { path: "/dashboard/crm/call-center-sim", ar: "تحكم خطوط الكول سنتر", en: "Call Center SIM Control" },
  { path: "/dashboard/crm/call-center-ksa-users", ar: "يوزرات السعودية", en: "KSA Users" },
  { path: "/dashboard/crm/call-center-egy-users", ar: "يوزرات مصر", en: "Egypt Users" },
  { path: "/dashboard/crm/call-center-agents", ar: "إدارة الأجنتس", en: "Agents Management" },
  { path: "/dashboard/crm/whatsapp-numbers", ar: "أرقام واتساب", en: "WhatsApp Numbers" },
  { path: "/dashboard/crm/campaigns", ar: "الحملات", en: "Campaigns" },
  { path: "/dashboard/support", ar: "الدعم الفني (IT)", en: "IT Support" },
];

const TEAMS = [
  { v: "call_center", ar: "كول سنتر", en: "Call Center" },
  { v: "moderation", ar: "موديريشن", en: "Moderation" },
  { v: "birdie_support", ar: "دعم بيردي", en: "Birdie Support" },
  { v: "campaign_monitor", ar: "متابعة (مونيتور)", en: "Monitor" },
];
const ROLES = [
  { v: "agent", ar: "موظف", en: "Agent" },
  { v: "supervisor", ar: "مشرف", en: "Supervisor" },
  { v: "manager", ar: "مدير", en: "Manager" },
];
const BRANDS = [
  { v: "", ar: "— بدون —", en: "— None —" },
  { v: "birdie", ar: "بيردي", en: "Birdie" },
  { v: "sanad", ar: "سند", en: "Sanad" },
  { v: "melsya", ar: "ميليسا", en: "Melsya" },
  { v: "uae", ar: "الإمارات", en: "UAE" },
];

const emptyDraft = {
  full_name: "",
  username: "",
  password: "",
  team: "call_center",
  role: "agent",
  brand: "birdie",
  allowed_paths: ["/dashboard/crm/omnichannel-inbox"] as string[],
};

export default function AdminUsersPage() {
  const router = useRouter();
  const { language } = useLanguage();
  const isAr = language === "ar";
  const L = (ar: string, en: string) => (isAr ? ar : en);
  const pick = (o: { ar: string; en: string }) => (isAr ? o.ar : o.en);

  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string>("");
  const [toast, setToast] = useState<string>("");

  const [editing, setEditing] = useState<Agent | null>(null);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState(emptyDraft);
  const [created, setCreated] = useState<{ username: string; password: string } | null>(null);
  const [editPassword, setEditPassword] = useState("");

  useEffect(() => {
    const role = typeof window !== "undefined" ? localStorage.getItem("user_role") : null;
    setAuthorized(role === "admin");
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/call-center/agents", { cache: "no-store" });
      const j = await r.json();
      if (!j.ok) setError(j.message || "Failed to load users");
      else setAgents((j.agents || []) as Agent[]);
    } catch {
      setError("Connection error");
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (authorized) void load();
  }, [authorized, load]);

  const flash = (m: string) => {
    setToast(m);
    window.setTimeout(() => setToast(""), 2600);
  };

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return agents;
    return agents.filter(
      (a) =>
        a.username.toLowerCase().includes(s) ||
        (a.display_name || "").toLowerCase().includes(s) ||
        (a.team || "").toLowerCase().includes(s),
    );
  }, [agents, q]);

  async function patch(username: string, fields: Record<string, unknown>, note: string) {
    setBusy(username);
    try {
      const r = await fetch("/api/call-center/agents", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, ...fields }),
      });
      const j = await r.json();
      if (!j.ok) flash((isAr ? "خطأ: " : "Error: ") + (j.message || "save failed"));
      else {
        setAgents((prev) => prev.map((a) => (a.username === username ? (j.agent as Agent) : a)));
        flash(note);
      }
    } catch {
      flash(L("تعذّر الاتصال بالخادم", "Connection error"));
    }
    setBusy("");
  }

  async function toggleStatus(a: Agent) {
    const next = a.status === "paused" ? "active" : "paused";
    await patch(
      a.username,
      { status: next },
      next === "paused" ? L("تم إيقاف المستخدم مؤقتًا", "User suspended") : L("تم تفعيل المستخدم", "User activated"),
    );
  }

  async function saveEdit() {
    if (!editing) return;
    const fields: Record<string, unknown> = {
      display_name: editing.display_name || editing.username,
      role: editing.role || "agent",
      team: editing.team || "call_center",
      brand: editing.brand || null,
      allowed_paths: editing.allowed_paths,
      sip_extension: editing.sip_extension || null,
    };
    if (editPassword.trim()) fields.password = editPassword.trim();
    await patch(editing.username, fields, L("تم حفظ التعديلات", "Changes saved"));
    setEditPassword("");
    setEditing(null);
  }

  async function redistributeLeads(a: Agent) {
    const ok = window.confirm(
      L(
        `إعادة توزيع كل ليدز "${a.display_name || a.username}" على باقي الفريق وإيقافه من استلام ليدز جديدة؟`,
        `Redistribute all leads of "${a.display_name || a.username}" to the rest of the team and stop them receiving new leads?`,
      ),
    );
    if (!ok) return;
    setBusy(a.username);
    try {
      const r = await fetch("/api/call-center/agents/redistribute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from: a.username, pause: true }),
      });
      const j = await r.json();
      if (!j.ok) flash((isAr ? "خطأ: " : "Error: ") + (j.message || "failed"));
      else {
        setAgents((prev) =>
          prev.map((x) => (x.username === a.username ? { ...x, status: j.paused ? "paused" : x.status } : x)),
        );
        setEditing(null);
        flash(L(`تم توزيع ${j.moved} ليد وإيقاف المستخدم`, `Moved ${j.moved} leads and suspended the user`));
      }
    } catch {
      flash(L("تعذّر الاتصال بالخادم", "Connection error"));
    }
    setBusy("");
  }

  async function deleteUser(a: Agent) {
    const ok = window.confirm(
      L(
        `حذف المستخدم "${a.display_name || a.username}" نهائيًا؟ لا يمكن التراجع.`,
        `Permanently delete "${a.display_name || a.username}"? This cannot be undone.`,
      ),
    );
    if (!ok) return;
    setBusy(a.username);
    try {
      const r = await fetch("/api/call-center/agents", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: a.username }),
      });
      const j = await r.json();
      if (!j.ok) flash((isAr ? "خطأ: " : "Error: ") + (j.message || "delete failed"));
      else {
        setAgents((prev) => prev.filter((x) => x.username !== a.username));
        setEditing(null);
        flash(L("تم حذف المستخدم", "User deleted"));
      }
    } catch {
      flash(L("تعذّر الاتصال بالخادم", "Connection error"));
    }
    setBusy("");
  }

  async function createUser() {
    if (!draft.full_name.trim() || !draft.username.trim() || !draft.password.trim()) {
      flash(L("الاسم واليوزر والباسورد مطلوبين", "Name, username and password are required"));
      return;
    }
    setBusy("__create__");
    try {
      const r = await fetch("/api/call-center/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: draft.full_name.trim(),
          username: draft.username.trim(),
          password: draft.password.trim(),
          team: draft.team,
          role: draft.role,
          brand: draft.brand || undefined,
          allowed_paths: draft.allowed_paths,
        }),
      });
      const j = await r.json();
      if (!j.ok) flash((isAr ? "خطأ: " : "Error: ") + (j.message || "create failed"));
      else {
        setCreated({ username: j.credentials?.username || draft.username, password: draft.password.trim() });
        setCreating(false);
        setDraft(emptyDraft);
        await load();
      }
    } catch {
      flash(L("تعذّر الاتصال بالخادم", "Connection error"));
    }
    setBusy("");
  }

  const togglePath = (list: string[], path: string) =>
    list.includes(path) ? list.filter((p) => p !== path) : [...list, path];

  if (authorized === null) return null;
  if (!authorized) {
    return (
      <div style={S.gate}>
        <div style={{ fontSize: 40 }}>🔒</div>
        <h2 style={{ margin: "8px 0", color: "#0f2c52" }}>{L("هذه الصفحة للأدمن فقط", "This page is admin-only")}</h2>
        <p style={{ color: "#5b6472" }}>{L("ليس لديك صلاحية إدارة المستخدمين.", "You do not have permission to manage users.")}</p>
        <button style={S.btnGhost} onClick={() => router.push("/dashboard")}>{L("العودة", "Back")}</button>
      </div>
    );
  }

  const dir = isAr ? "rtl" : "ltr";
  const alignStart: CSSProperties = { textAlign: isAr ? "right" : "left" };

  return (
    <div dir={dir} style={S.wrap}>
      <div style={S.head}>
        <div style={alignStart}>
          <h1 style={S.h1}>{L("إدارة المستخدمين والصلاحيات", "User Management & Permissions")}</h1>
          <p style={S.sub}>
            {L(
              "تحكم كامل في مستخدمي النظام — الصلاحيات، الإنشاء، والإيقاف المؤقت. (للأدمن فقط)",
              "Full control over system users — permissions, creation, and suspension. (Admin only)",
            )}
          </p>
        </div>
        <button style={S.btnGold} onClick={() => { setCreated(null); setDraft(emptyDraft); setCreating(true); }}>
          {L("+ مستخدم جديد", "+ New User")}
        </button>
      </div>

      <div style={S.toolbar}>
        <input
          style={S.search}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={L("بحث بالاسم أو اليوزر أو الفريق…", "Search by name, username, or team…")}
        />
        <button style={S.btnGhost} onClick={() => void load()}>{L("تحديث", "Refresh")}</button>
        <span style={{ color: "#5b6472", fontSize: 13 }}>{filtered.length} {L("مستخدم", "users")}</span>
      </div>

      {error ? <div style={S.err}>{error}</div> : null}

      <div style={S.tableWrap}>
        <table style={S.table}>
          <thead>
            <tr>
              <th style={{ ...S.th, ...alignStart }}>{L("المستخدم", "User")}</th>
              <th style={{ ...S.th, ...alignStart }}>{L("الفريق / الدور", "Team / Role")}</th>
              <th style={{ ...S.th, ...alignStart }}>{L("البراند", "Brand")}</th>
              <th style={{ ...S.th, ...alignStart }}>{L("الصفحات", "Pages")}</th>
              <th style={{ ...S.th, ...alignStart }}>{L("الحالة", "Status")}</th>
              <th style={{ ...S.th, ...alignStart }}>{L("إجراءات", "Actions")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td style={S.td} colSpan={6}>{L("جاري التحميل…", "Loading…")}</td></tr>
            ) : filtered.length === 0 ? (
              <tr><td style={S.td} colSpan={6}>{L("لا يوجد مستخدمون", "No users")}</td></tr>
            ) : (
              filtered.map((a) => {
                const paused = a.status === "paused";
                return (
                  <tr key={a.username} style={paused ? { opacity: 0.6 } : undefined}>
                    <td style={S.td}>
                      <div style={{ fontWeight: 800, color: "#0f2c52", ...alignStart }}>{a.display_name || a.username}</div>
                      <div style={{ fontFamily: "monospace", direction: "ltr", textAlign: isAr ? "right" : "left", color: "#5b6472", fontSize: 12 }}>{a.username}</div>
                    </td>
                    <td style={S.td}>
                      <div style={alignStart}>{TEAMS.find((t) => t.v === a.team) ? pick(TEAMS.find((t) => t.v === a.team)!) : a.team || "—"}</div>
                      <div style={{ fontSize: 12, color: "#5b6472", ...alignStart }}>{ROLES.find((r) => r.v === a.role) ? pick(ROLES.find((r) => r.v === a.role)!) : a.role}</div>
                    </td>
                    <td style={S.td}>{BRANDS.find((b) => b.v === (a.brand || "")) ? pick(BRANDS.find((b) => b.v === (a.brand || ""))!) : a.brand || "—"}</td>
                    <td style={S.td}>
                      <span style={S.badge}>{(a.allowed_paths || []).length} {L("صفحة", "pages")}</span>
                    </td>
                    <td style={S.td}>
                      <span style={{ ...S.pill, background: paused ? "#fdecec" : "#e7f6ee", color: paused ? "#b23b3b" : "#137a3f" }}>
                        {paused ? L("موقوف", "Suspended") : L("نشط", "Active")}
                      </span>
                    </td>
                    <td style={S.td}>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button style={S.btnSm} disabled={busy === a.username} onClick={() => { setEditPassword(""); setEditing({ ...a, allowed_paths: [...(a.allowed_paths || [])] }); }}>
                          {L("الصلاحيات", "Permissions")}
                        </button>
                        <button
                          style={{ ...S.btnSm, borderColor: paused ? "#137a3f" : "#b23b3b", color: paused ? "#137a3f" : "#b23b3b" }}
                          disabled={busy === a.username}
                          onClick={() => void toggleStatus(a)}
                        >
                          {paused ? L("تشغيل", "Activate") : L("إيقاف", "Suspend")}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* ---------- Edit permissions modal ---------- */}
      {editing ? (
        <div style={S.overlay} onClick={() => setEditing(null)}>
          <div style={S.modal} dir={dir} onClick={(e) => e.stopPropagation()}>
            <h3 style={S.modalTitle}>{L("صلاحيات:", "Permissions:")} {editing.display_name || editing.username}</h3>
            <div style={S.formGrid}>
              <label style={S.field}><span>{L("الاسم الظاهر", "Display name")}</span>
                <input style={S.input} value={editing.display_name || ""} onChange={(e) => setEditing({ ...editing, display_name: e.target.value })} />
              </label>
              <label style={S.field}><span>{L("الفريق", "Team")}</span>
                <select style={S.input} value={editing.team || "call_center"} onChange={(e) => setEditing({ ...editing, team: e.target.value })}>
                  {TEAMS.map((t) => <option key={t.v} value={t.v}>{pick(t)}</option>)}
                </select>
              </label>
              <label style={S.field}><span>{L("الدور", "Role")}</span>
                <select style={S.input} value={editing.role || "agent"} onChange={(e) => setEditing({ ...editing, role: e.target.value })}>
                  {ROLES.map((r) => <option key={r.v} value={r.v}>{pick(r)}</option>)}
                </select>
              </label>
              <label style={S.field}><span>{L("البراند", "Brand")}</span>
                <select style={S.input} value={editing.brand || ""} onChange={(e) => setEditing({ ...editing, brand: e.target.value || null })}>
                  {BRANDS.map((b) => <option key={b.v} value={b.v}>{pick(b)}</option>)}
                </select>
              </label>
              <label style={S.field}><span>{L("تحويلة SIP (اختياري)", "SIP extension (optional)")}</span>
                <input style={S.input} value={editing.sip_extension || ""} onChange={(e) => setEditing({ ...editing, sip_extension: e.target.value })} />
              </label>
              <label style={S.field}><span>{L("كلمة مرور جديدة (اختياري)", "New password (optional)")}</span>
                <input style={{ ...S.input, direction: "ltr", textAlign: "left" }} placeholder={L("اتركها فارغة لعدم التغيير", "leave blank to keep")} value={editPassword} onChange={(e) => setEditPassword(e.target.value)} />
              </label>
            </div>

            <div style={S.permHead}>{L("الصفحات التي تظهر للمستخدم", "Pages visible to this user")}</div>
            <div style={S.permGrid}>
              {PAGES.map((p) => {
                const on = editing.allowed_paths.includes(p.path);
                return (
                  <label key={p.path} style={{ ...S.perm, ...(on ? S.permOn : {}) }}>
                    <input type="checkbox" checked={on} onChange={() => setEditing({ ...editing, allowed_paths: togglePath(editing.allowed_paths, p.path) })} />
                    {pick(p)}
                  </label>
                );
              })}
            </div>

            <div style={{ ...S.modalFoot, justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button style={S.btnDanger} disabled={busy === editing.username} onClick={() => void deleteUser(editing)}>
                  {L("حذف نهائي", "Delete")}
                </button>
                <button style={S.btnWarn} disabled={busy === editing.username} onClick={() => void redistributeLeads(editing)}>
                  {L("توزيع ليدزه + إيقاف", "Redistribute leads + suspend")}
                </button>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button style={S.btnGhost} onClick={() => setEditing(null)}>{L("إلغاء", "Cancel")}</button>
                <button style={S.btnGold} disabled={busy === editing.username} onClick={() => void saveEdit()}>{L("حفظ", "Save")}</button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* ---------- Create modal ---------- */}
      {creating ? (
        <div style={S.overlay} onClick={() => setCreating(false)}>
          <div style={S.modal} dir={dir} onClick={(e) => e.stopPropagation()}>
            <h3 style={S.modalTitle}>{L("إنشاء مستخدم جديد", "Create New User")}</h3>
            <div style={S.formGrid}>
              <label style={S.field}><span>{L("الاسم الكامل", "Full name")}</span>
                <input style={S.input} value={draft.full_name} onChange={(e) => setDraft({ ...draft, full_name: e.target.value })} />
              </label>
              <label style={S.field}><span>{L("اسم المستخدم (يوزر)", "Username")}</span>
                <input style={{ ...S.input, direction: "ltr", textAlign: "left" }} placeholder="m_1234" value={draft.username} onChange={(e) => setDraft({ ...draft, username: e.target.value })} />
              </label>
              <label style={S.field}><span>{L("كلمة المرور", "Password")}</span>
                <input style={{ ...S.input, direction: "ltr", textAlign: "left" }} value={draft.password} onChange={(e) => setDraft({ ...draft, password: e.target.value })} />
              </label>
              <label style={S.field}><span>{L("الفريق", "Team")}</span>
                <select style={S.input} value={draft.team} onChange={(e) => setDraft({ ...draft, team: e.target.value })}>
                  {TEAMS.map((t) => <option key={t.v} value={t.v}>{pick(t)}</option>)}
                </select>
              </label>
              <label style={S.field}><span>{L("الدور", "Role")}</span>
                <select style={S.input} value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })}>
                  {ROLES.map((r) => <option key={r.v} value={r.v}>{pick(r)}</option>)}
                </select>
              </label>
              <label style={S.field}><span>{L("البراند", "Brand")}</span>
                <select style={S.input} value={draft.brand} onChange={(e) => setDraft({ ...draft, brand: e.target.value })}>
                  {BRANDS.map((b) => <option key={b.v} value={b.v}>{pick(b)}</option>)}
                </select>
              </label>
            </div>
            <div style={S.permHead}>{L("الصفحات التي تظهر للمستخدم", "Pages visible to this user")}</div>
            <div style={S.permGrid}>
              {PAGES.map((p) => {
                const on = draft.allowed_paths.includes(p.path);
                return (
                  <label key={p.path} style={{ ...S.perm, ...(on ? S.permOn : {}) }}>
                    <input type="checkbox" checked={on} onChange={() => setDraft({ ...draft, allowed_paths: togglePath(draft.allowed_paths, p.path) })} />
                    {pick(p)}
                  </label>
                );
              })}
            </div>
            <div style={S.modalFoot}>
              <button style={S.btnGhost} onClick={() => setCreating(false)}>{L("إلغاء", "Cancel")}</button>
              <button style={S.btnGold} disabled={busy === "__create__"} onClick={() => void createUser()}>{L("إنشاء", "Create")}</button>
            </div>
          </div>
        </div>
      ) : null}

      {/* ---------- Created credentials ---------- */}
      {created ? (
        <div style={S.overlay} onClick={() => setCreated(null)}>
          <div style={{ ...S.modal, maxWidth: 420 }} dir={dir} onClick={(e) => e.stopPropagation()}>
            <h3 style={S.modalTitle}>{L("تم إنشاء المستخدم ✅", "User created ✅")}</h3>
            <p style={{ color: "#5b6472", fontSize: 13 }}>{L("احفظ بيانات الدخول:", "Save the credentials:")}</p>
            <div style={S.credBox}>
              <div>{L("اليوزر", "Username")}: <b style={{ fontFamily: "monospace" }}>{created.username}</b></div>
              <div>{L("الباسورد", "Password")}: <b style={{ fontFamily: "monospace" }}>{created.password}</b></div>
            </div>
            <div style={S.modalFoot}>
              <button style={S.btnGold} onClick={() => setCreated(null)}>{L("تمام", "Done")}</button>
            </div>
          </div>
        </div>
      ) : null}

      {toast ? <div style={{ ...S.toast, [isAr ? "right" : "left"]: 20 }}>{toast}</div> : null}
    </div>
  );
}

const S: Record<string, CSSProperties> = {
  wrap: { maxWidth: 1100, margin: "0 auto", padding: 4 },
  gate: { textAlign: "center", padding: "80px 20px", maxWidth: 460, margin: "0 auto" },
  head: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 12 },
  h1: { margin: 0, color: "#0f2c52", fontSize: 22, fontWeight: 900 },
  sub: { margin: "4px 0 0", color: "#5b6472", fontSize: 13 },
  toolbar: { display: "flex", gap: 8, alignItems: "center", marginBottom: 10 },
  search: { flex: 1, maxWidth: 380, padding: "9px 12px", border: "1px solid #e4e7ec", borderRadius: 10, fontSize: 14 },
  err: { background: "#fdecec", color: "#b23b3b", padding: "8px 12px", borderRadius: 8, marginBottom: 10, fontSize: 13 },
  tableWrap: { overflowX: "auto", border: "1px solid #e4e7ec", borderRadius: 14, background: "#fff" },
  table: { width: "100%", borderCollapse: "collapse", fontSize: 13.5 },
  th: { padding: "11px 14px", background: "#0f2c52", color: "#fff", fontWeight: 800, whiteSpace: "nowrap" },
  td: { padding: "10px 14px", borderBottom: "1px solid #eef1f5", verticalAlign: "middle" },
  badge: { background: "#eef2f9", color: "#0f2c52", borderRadius: 20, padding: "2px 10px", fontSize: 12, fontWeight: 700 },
  pill: { borderRadius: 20, padding: "3px 12px", fontSize: 12, fontWeight: 800 },
  btnGold: { background: "#c9a24b", color: "#0f2c52", border: "none", borderRadius: 10, padding: "9px 16px", fontWeight: 800, cursor: "pointer" },
  btnGhost: { background: "#fff", color: "#0f2c52", border: "1px solid #cfd6e0", borderRadius: 10, padding: "9px 16px", fontWeight: 700, cursor: "pointer" },
  btnDanger: { background: "#fff", color: "#b23b3b", border: "1px solid #e6b0b0", borderRadius: 10, padding: "9px 16px", fontWeight: 800, cursor: "pointer" },
  btnWarn: { background: "#fff", color: "#9a6a00", border: "1px solid #e3c98a", borderRadius: 10, padding: "9px 16px", fontWeight: 800, cursor: "pointer" },
  btnSm: { background: "#fff", color: "#0f2c52", border: "1px solid #cfd6e0", borderRadius: 8, padding: "5px 12px", fontWeight: 700, fontSize: 12.5, cursor: "pointer" },
  overlay: { position: "fixed", inset: 0, background: "rgba(15,44,82,.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, zIndex: 200 },
  modal: { background: "#fff", borderRadius: 16, padding: 20, width: "100%", maxWidth: 620, maxHeight: "88vh", overflowY: "auto", boxShadow: "0 24px 60px rgba(15,44,82,.3)" },
  modalTitle: { margin: "0 0 12px", color: "#0f2c52", fontSize: 17, fontWeight: 900 },
  formGrid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 },
  field: { display: "flex", flexDirection: "column", gap: 4, fontSize: 12.5, color: "#5b6472", fontWeight: 700 },
  input: { padding: "8px 10px", border: "1px solid #d7dce4", borderRadius: 8, fontSize: 14, color: "#1f2937" },
  permHead: { margin: "14px 0 6px", fontWeight: 800, color: "#0f2c52", fontSize: 14 },
  permGrid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 },
  perm: { display: "flex", alignItems: "center", gap: 8, border: "1px solid #e4e7ec", borderRadius: 8, padding: "7px 10px", fontSize: 12.5, cursor: "pointer", color: "#1f2937" },
  permOn: { borderColor: "#c9a24b", background: "#faf5e8" },
  modalFoot: { display: "flex", justifyContent: "flex-start", gap: 8, marginTop: 16 },
  credBox: { background: "#f7f9fc", border: "1px solid #e4e7ec", borderRadius: 10, padding: 12, display: "grid", gap: 6, direction: "ltr", textAlign: "left" },
  toast: { position: "fixed", bottom: 20, background: "#0f2c52", color: "#fff", padding: "10px 18px", borderRadius: 10, zIndex: 300, fontSize: 13.5, boxShadow: "0 10px 30px rgba(0,0,0,.2)" },
};
