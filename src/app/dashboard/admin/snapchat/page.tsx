"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { useRouter, useSearchParams } from "next/navigation";

/* ------------------------------------------------------------------ */
/*  Admin-only — Snapchat Lead Form ads → MegaChat leads               */
/*  1) connect the Snap Business account (OAuth, once)                 */
/*  2) pick a brand per lead form → we register our webhook on it      */
/*  3) every new submission is distributed like a WhatsApp ad lead     */
/* ------------------------------------------------------------------ */

type LinkedForm = {
  form_id: string;
  form_name: string;
  ad_account_id: string;
  brand: string;
  integration_id: string;
  linked_at: string;
};

type FormRow = {
  form_id: string;
  form_name: string;
  ad_account_id: string;
  ad_account_name: string;
  linked: LinkedForm | null;
};

type LeadLog = {
  lead_id: string;
  form_name: string;
  campaign_name: string | null;
  name: string | null;
  phone: string | null;
  brand: string | null;
  owner: string | null;
  status: "distributed" | "existing_owner" | "no_phone";
  received_at: string;
};

type StatusResponse = {
  ok: boolean;
  configured: boolean;
  connected: boolean;
  connected_at: string | null;
  forms: FormRow[];
  forms_error?: string;
  recent_leads: LeadLog[];
  message?: string;
};

const BRANDS = [
  { value: "birdie", label: "Birdie — بيردي" },
  { value: "melsya", label: "Melysa — ميليسا" },
];

const STATUS_LABEL: Record<LeadLog["status"], string> = {
  distributed: "✅ اتوزّع",
  existing_owner: "↩️ عميل موجود — فضل مع نفس الموظف",
  no_phone: "⚠️ من غير رقم",
};

export default function SnapchatLeadsPage() {
  // useSearchParams needs a Suspense boundary to build.
  return (
    <Suspense fallback={null}>
      <SnapchatLeads />
    </Suspense>
  );
}

function SnapchatLeads() {
  const router = useRouter();
  const params = useSearchParams();
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [data, setData] = useState<StatusResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string>("");
  const [notice, setNotice] = useState<string>("");

  useEffect(() => {
    const role = typeof window !== "undefined" ? localStorage.getItem("user_role") : null;
    setAuthorized(role === "admin");
  }, []);

  useEffect(() => {
    if (params.get("connected")) setNotice("✅ تم ربط حساب سناب شات بنجاح");
    else if (params.get("error")) setNotice(`❌ الربط فشل: ${params.get("error")}`);
  }, [params]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/snapchat/forms", { cache: "no-store" });
      setData((await res.json()) as StatusResponse);
    } catch {
      setNotice("❌ تعذّر تحميل البيانات");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authorized) void load();
  }, [authorized, load]);

  async function link(form: FormRow) {
    const brand = picked[form.form_id] || form.linked?.brand || "";
    if (!brand) {
      setNotice("اختار البراند الأول");
      return;
    }
    setBusy(form.form_id);
    setNotice("");
    try {
      const res = await fetch("/api/snapchat/forms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          form_id: form.form_id,
          form_name: form.form_name,
          ad_account_id: form.ad_account_id,
          brand,
        }),
      });
      const json = (await res.json()) as { ok: boolean; message?: string };
      setNotice(json.ok ? `✅ الفورم "${form.form_name}" اتربط — الليدز الجديدة هتتوزع أوتوماتيك` : `❌ ${json.message || "فشل الربط"}`);
      if (json.ok) await load();
    } finally {
      setBusy("");
    }
  }

  if (authorized === null) return null;
  if (!authorized) {
    return (
      <div style={S.gate}>
        <div style={{ fontSize: 40 }}>🔒</div>
        <h2 style={{ margin: "8px 0", color: "#0f2c52" }}>هذه الصفحة للأدمن فقط</h2>
        <button style={S.btnGhost} onClick={() => router.push("/dashboard")}>العودة</button>
      </div>
    );
  }

  const connected = Boolean(data?.connected);

  return (
    <div dir="rtl" style={S.wrap}>
      <h1 style={S.h1}>👻 ليدز سناب شات</h1>
      <p style={S.sub}>
        بيسحب ليدز فورم إعلانات سناب شات (Lead Form) لحظة تسجيلها، ويوزّعها على الموظفين بالدور زي ليدز
        الفيسبوك والانستجرام، وتظهر في Mega Chat بشارة سناب شات.
      </p>

      {notice ? <div style={S.notice}>{notice}</div> : null}

      {/* Step 1 — connection */}
      <div style={S.card}>
        <div style={S.stepHead}>
          <b style={{ color: "#0f2c52" }}>١) ربط حساب Snap Business</b>
          <span style={connected ? S.pillOk : S.pillOff}>{connected ? "متصل" : "غير متصل"}</span>
        </div>
        {data && !data.configured ? (
          <div style={{ color: "#b42318", fontSize: 13 }}>بيانات تطبيق سناب (Client ID / Secret) مش متسجّلة على السيرفر.</div>
        ) : (
          <>
            <p style={{ ...S.sub, margin: "6px 0 10px" }}>
              سجّل دخول بحساب عليه صلاحية <b>Organization Admin</b> على حساب الإعلانات. بتتعمل مرة واحدة.
              {data?.connected_at ? ` — آخر ربط: ${new Date(data.connected_at).toLocaleString("ar-EG")}` : ""}
            </p>
            <a href="/api/snapchat/oauth/start" style={S.btnGold}>
              {connected ? "🔄 إعادة الربط" : "🔗 ربط سناب شات"}
            </a>
          </>
        )}
      </div>

      {/* Step 2 — forms */}
      <div style={S.card}>
        <div style={S.stepHead}>
          <b style={{ color: "#0f2c52" }}>٢) الفورمز — اختار البراند لكل فورم واربطه</b>
          <button style={S.btnSmall} onClick={() => void load()} disabled={loading}>
            {loading ? "…" : "تحديث"}
          </button>
        </div>
        {!connected ? (
          <div style={S.empty}>اربط الحساب الأول عشان تظهر الفورمز.</div>
        ) : data?.forms_error ? (
          <div style={{ color: "#b42318", fontSize: 13 }}>❌ {data.forms_error}</div>
        ) : !data?.forms.length ? (
          <div style={S.empty}>{loading ? "جاري التحميل…" : "مفيش فورمز على الحساب ده."}</div>
        ) : (
          <div style={{ display: "grid", gap: 8 }}>
            {data.forms.map((f) => (
              <div key={f.form_id} style={S.row}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 800, color: "#0f2c52" }}>{f.form_name}</div>
                  <div style={{ fontSize: 11.5, color: "#5b6472" }}>
                    {f.ad_account_name} · <span style={{ direction: "ltr", unicodeBidi: "embed" }}>{f.form_id}</span>
                  </div>
                </div>
                <select
                  style={S.select}
                  value={picked[f.form_id] ?? f.linked?.brand ?? ""}
                  onChange={(e) => setPicked((p) => ({ ...p, [f.form_id]: e.target.value }))}
                >
                  <option value="">— البراند —</option>
                  {BRANDS.map((b) => (
                    <option key={b.value} value={b.value}>
                      {b.label}
                    </option>
                  ))}
                </select>
                {f.linked && (picked[f.form_id] ?? f.linked.brand) === f.linked.brand ? (
                  <span style={S.pillOk}>مربوط ✅</span>
                ) : (
                  <button style={S.btnSmallGold} disabled={busy === f.form_id} onClick={() => void link(f)}>
                    {busy === f.form_id ? "…" : f.linked ? "حفظ البراند" : "ربط"}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Step 3 — incoming leads */}
      <div style={S.card}>
        <b style={{ color: "#0f2c52" }}>٣) آخر الليدز اللي وصلت</b>
        {!data?.recent_leads.length ? (
          <div style={S.empty}>لسه مفيش ليدز وصلت.</div>
        ) : (
          <div style={{ overflowX: "auto", marginTop: 8 }}>
            <table style={S.table}>
              <thead>
                <tr>
                  <th style={S.th}>الوقت</th>
                  <th style={S.th}>الاسم</th>
                  <th style={S.th}>الرقم</th>
                  <th style={S.th}>الفورم / الحملة</th>
                  <th style={S.th}>الموظف</th>
                  <th style={S.th}>الحالة</th>
                </tr>
              </thead>
              <tbody>
                {data.recent_leads.map((l) => (
                  <tr key={l.lead_id + l.received_at}>
                    <td style={S.td}>{new Date(l.received_at).toLocaleString("ar-EG")}</td>
                    <td style={S.td}>{l.name || "—"}</td>
                    <td style={{ ...S.td, direction: "ltr" }}>{l.phone || "—"}</td>
                    <td style={S.td}>
                      {l.form_name}
                      {l.campaign_name ? <div style={{ fontSize: 11, color: "#5b6472" }}>{l.campaign_name}</div> : null}
                    </td>
                    <td style={S.td}>{l.owner || "—"}</td>
                    <td style={S.td}>{STATUS_LABEL[l.status] || l.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

const S: Record<string, CSSProperties> = {
  wrap: { maxWidth: 980, margin: "0 auto", padding: 4 },
  gate: { textAlign: "center", padding: "80px 20px", maxWidth: 460, margin: "0 auto" },
  h1: { margin: 0, color: "#0f2c52", fontSize: 22, fontWeight: 900 },
  sub: { margin: "6px 0 14px", color: "#5b6472", fontSize: 13.5, lineHeight: 1.7 },
  notice: { border: "1px solid #e4e7ec", background: "#fffdf7", borderRadius: 12, padding: "10px 14px", marginBottom: 14, fontWeight: 700, color: "#0f2c52" },
  card: { border: "1px solid #e4e7ec", background: "#f7f9fc", borderRadius: 12, padding: "12px 16px", marginBottom: 14 },
  stepHead: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 },
  pillOk: { background: "#e7f6ec", color: "#137a3f", border: "1px solid #b9e3c6", borderRadius: 999, padding: "3px 10px", fontSize: 12, fontWeight: 800, whiteSpace: "nowrap" },
  pillOff: { background: "#fdecea", color: "#b42318", border: "1px solid #f5c2bd", borderRadius: 999, padding: "3px 10px", fontSize: 12, fontWeight: 800, whiteSpace: "nowrap" },
  btnGold: { display: "inline-block", background: "#c9a24b", color: "#0f2c52", border: "none", borderRadius: 12, padding: "11px 22px", fontWeight: 900, fontSize: 14, cursor: "pointer", textDecoration: "none" },
  btnGhost: { background: "#fff", color: "#0f2c52", border: "1px solid #cfd6e0", borderRadius: 10, padding: "8px 14px", fontWeight: 700, cursor: "pointer", marginTop: 10 },
  btnSmall: { background: "#fff", color: "#0f2c52", border: "1px solid #cfd6e0", borderRadius: 8, padding: "5px 12px", fontWeight: 700, cursor: "pointer", fontSize: 12.5 },
  btnSmallGold: { background: "#c9a24b", color: "#0f2c52", border: "none", borderRadius: 8, padding: "7px 16px", fontWeight: 900, cursor: "pointer", fontSize: 13, whiteSpace: "nowrap" },
  row: { display: "flex", alignItems: "center", gap: 10, background: "#fff", border: "1px solid #e4e7ec", borderRadius: 10, padding: "8px 12px", flexWrap: "wrap" },
  select: { border: "1px solid #cfd6e0", borderRadius: 8, padding: "6px 8px", fontSize: 13, background: "#fff" },
  empty: { color: "#9aa3b0", fontSize: 13, padding: "8px 0" },
  table: { width: "100%", borderCollapse: "collapse", fontSize: 12.5, background: "#fff" },
  th: { textAlign: "start", padding: "8px 10px", borderBottom: "1px solid #e4e7ec", color: "#5b6472", whiteSpace: "nowrap" },
  td: { padding: "8px 10px", borderBottom: "1px solid #f0f2f5", verticalAlign: "top" },
};
