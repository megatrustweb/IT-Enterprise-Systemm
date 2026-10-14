"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { useRouter, useSearchParams } from "next/navigation";

/* ------------------------------------------------------------------ */
/*  Admin-only — connect a Facebook Page (and its Instagram) to MegaChat */
/*  1) log in with Facebook once, as someone who administers the page   */
/*  2) the list below is the real answer to "is the page linked?" —     */
/*     it is what this app can actually reach, not what settings show   */
/*  3) pick a brand per page to point its Messenger webhooks here       */
/* ------------------------------------------------------------------ */

type LinkedPage = {
  page_id: string;
  page_name: string;
  brand: string;
  instagram_id: string | null;
  instagram_username: string | null;
  subscribed_fields: string[];
  linked_at: string;
};

type PageRow = {
  page_id: string;
  page_name: string;
  category: string | null;
  can_message: boolean;
  instagram_id: string | null;
  instagram_username: string | null;
  linked: LinkedPage | null;
};

type StatusResponse = {
  ok: boolean;
  configured: boolean;
  connected: boolean;
  connected_as: string | null;
  connected_at: string | null;
  token_kind: "login" | "system_user" | null;
  token_scopes: string[];
  missing_scopes: string[];
  redirect_uri: string;
  linked_pages: LinkedPage[];
  pages: PageRow[];
  pages_error?: string;
  message?: string;
};

/** Ticked when generating the System User token, or the page list stays empty. */
const NEEDED_SCOPES = [
  "pages_show_list",
  "pages_messaging",
  "pages_manage_metadata",
  "pages_read_engagement",
  "instagram_basic",
  "instagram_manage_messages",
  "whatsapp_business_management",
  "whatsapp_business_messaging",
];

const BRANDS = [
  { value: "birdie", label: "Birdie — بيردي" },
  { value: "melsya", label: "Melysa — ميليسا" },
];

export default function MessengerPagesPage() {
  // useSearchParams needs a Suspense boundary to build.
  return (
    <Suspense fallback={null}>
      <MessengerPages />
    </Suspense>
  );
}

function MessengerPages() {
  const router = useRouter();
  const params = useSearchParams();
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [data, setData] = useState<StatusResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string>("");
  const [notice, setNotice] = useState<string>("");
  const [token, setToken] = useState<string>("");

  useEffect(() => {
    const role = typeof window !== "undefined" ? localStorage.getItem("user_role") : null;
    setAuthorized(role === "admin");
  }, []);

  useEffect(() => {
    if (params.get("connected")) setNotice("✅ تم تسجيل الدخول بفيسبوك — شوف الصفحات تحت");
    else if (params.get("error")) setNotice(`❌ الربط فشل: ${params.get("error")}`);
  }, [params]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/messenger/pages", { cache: "no-store" });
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

  async function saveToken() {
    if (!token.trim()) {
      setNotice("الصق التوكن الأول");
      return;
    }
    setBusy("token");
    setNotice("");
    try {
      const res = await fetch("/api/messenger/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: token.trim() }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        name?: string | null;
        missing?: string[];
        message?: string;
      };
      if (!json.ok) {
        setNotice(`❌ ميتا رفضت التوكن: ${json.message || "غير صالح"}`);
        return;
      }
      setToken("");
      setNotice(
        json.missing?.length
          ? `⚠️ التوكن اتسجّل باسم "${json.name || "?"}" بس ناقصه صلاحيات: ${json.missing.join(" · ")}`
          : `✅ التوكن اتسجّل باسم "${json.name || "?"}" وكل الصلاحيات المطلوبة موجودة`,
      );
      await load();
    } finally {
      setBusy("");
    }
  }

  async function link(page: PageRow) {
    const brand = picked[page.page_id] || page.linked?.brand || "";
    if (!brand) {
      setNotice("اختار البراند الأول");
      return;
    }
    setBusy(page.page_id);
    setNotice("");
    try {
      const res = await fetch("/api/messenger/pages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ page_id: page.page_id, page_name: page.page_name, brand }),
      });
      const json = (await res.json()) as { ok: boolean; message?: string };
      setNotice(
        json.ok
          ? `✅ صفحة "${page.page_name}" اتربطت — رسايل الماسنجر هتبدأ توصل`
          : `❌ ${json.message || "فشل الربط"}`,
      );
      if (json.ok) await load();
    } finally {
      setBusy("");
    }
  }

  async function unlink(page: PageRow) {
    setBusy(page.page_id);
    setNotice("");
    try {
      const res = await fetch(`/api/messenger/pages?page_id=${encodeURIComponent(page.page_id)}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as { ok: boolean; message?: string };
      setNotice(json.ok ? `تم فصل صفحة "${page.page_name}"` : `❌ ${json.message || "فشل الفصل"}`);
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
      <h1 style={S.h1}>💬 ربط صفحة فيسبوك وانستجرام</h1>
      <p style={S.sub}>
        بيربط صفحة الفيسبوك وحساب الانستجرام المربوط بيها على نفس تطبيق ميتا اللي الواتس الرسمي شغال عليه.
        التطبيق واحد، بس الماسنجر منتج منفصل بويبهوك خاص بيه — <b>الواتس ورقمه وويبهوكه مش بيتلمسوا</b>.
      </p>

      {notice ? <div style={S.notice}>{notice}</div> : null}

      {/* Step 1 — the token. A System User token is the sturdier of the two. */}
      <div style={S.card}>
        <div style={S.stepHead}>
          <b style={{ color: "#0f2c52" }}>١) صلاحية الوصول للصفحات</b>
          <span style={connected ? S.pillOk : S.pillOff}>
            {connected
              ? data?.token_kind === "system_user"
                ? "متصل — System User"
                : "متصل — حساب شخصي"
              : "غير متصل"}
          </span>
        </div>

        {data && !data.configured ? (
          <div style={{ color: "#b42318", fontSize: 13 }}>
            <b>META_APP_ID</b> مش متسجّل على السيرفر. ضيفه في ملف <code>.env</code> وبعدها اعمل ريستارت.
          </div>
        ) : (
          <>
            {connected ? (
              <p style={{ ...S.sub, margin: "6px 0 10px" }}>
                متصل حاليًا باسم <b>{data?.connected_as || "?"}</b>
                {data?.connected_at ? ` — ${new Date(data.connected_at).toLocaleString("ar-EG")}` : ""}
              </p>
            ) : null}

            {data?.missing_scopes?.length ? (
              <div style={S.warnBox}>
                ⚠️ التوكن الحالي ناقصه صلاحيات، ومن غيرها الصفحات مش هتظهر:
                <div style={S.code}>{data.missing_scopes.join("  ·  ")}</div>
                ولّد توكن جديد لنفس الـ System User وفعّل الصلاحيات كلها.
              </div>
            ) : null}

            {/* The recommended route: a token owned by the business, not a person. */}
            <div style={S.inner}>
              <b style={{ color: "#0f2c52", fontSize: 13 }}>
                الطريقة المفضّلة — توكن System User (زي الواتس بالظبط)
              </b>
              <p style={{ ...S.sub, margin: "6px 0 8px" }}>
                التوكن بيبقى ملك البيزنس مش ملك شخص، فمش بيقع لو حد سابت الشركة أو غيّر الباسورد.
                ولّده من: <b>Business settings ➜ Users ➜ System users ➜ Mega ➜ Generate new token</b>،
                اختار تطبيق <b>Test</b>، وفعّل الصلاحيات دي:
              </p>
              <div style={S.code}>{NEEDED_SCOPES.join("  ·  ")}</div>
              <p style={{ ...S.sub, margin: "8px 0 8px", color: "#7a5a12" }}>
                فعّل صلاحيات الواتس كمان في نفس التوكن، عشان لو التوكن القديم بَطَل بعد التوليد يكون
                عندنا توكن واحد يشتغل للاتنين.
              </p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <input
                  type="password"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="الصق التوكن هنا"
                  style={S.input}
                  autoComplete="off"
                />
                <button style={S.btnSmallGold} disabled={busy === "token"} onClick={() => void saveToken()}>
                  {busy === "token" ? "…" : "حفظ التوكن"}
                </button>
              </div>
              <div style={S.hint}>التوكن بيتخزّن على السيرفر وعمره ما بيرجع للمتصفح تاني.</div>
            </div>

            {/* The fallback, kept because it needs nothing from Business settings. */}
            <details style={{ marginTop: 10 }}>
              <summary style={S.summary}>أو سجّل دخول بحساب فيسبوك شخصي</summary>
              <p style={{ ...S.sub, margin: "8px 0 10px" }}>
                لازم الحساب يكون <b>معيّن على الصفحة</b> بصلاحية Messages — مش كفاية إنه أدمن على البيزنس.
                التعيين من Business settings ➜ Pages ➜ اختار الصفحة ➜ People.
              </p>
              <a href="/api/messenger/oauth/start" style={S.btnGold}>
                {connected ? "🔄 إعادة تسجيل الدخول" : "🔗 تسجيل الدخول بفيسبوك"}
              </a>
              {data?.redirect_uri ? (
                <div style={S.hint}>
                  لو ظهر خطأ <b>redirect_uri</b>: لازم اللينك ده يكون مضاف تحت Facebook Login ➜ Settings
                  ➜ Valid OAuth Redirect URIs:
                  <div style={S.code}>{data.redirect_uri}</div>
                </div>
              ) : null}
            </details>
          </>
        )}
      </div>

      {/* Step 2 — the pages this app can really see */}
      <div style={S.card}>
        <div style={S.stepHead}>
          <b style={{ color: "#0f2c52" }}>٢) الصفحات اللي التطبيق بيشوفها فعلاً</b>
          <button style={S.btnSmall} onClick={() => void load()} disabled={loading}>
            {loading ? "…" : "تحديث"}
          </button>
        </div>
        {!connected ? (
          <div style={S.empty}>سجّل دخول الأول عشان تظهر الصفحات.</div>
        ) : data?.pages_error ? (
          <div style={{ color: "#b42318", fontSize: 13 }}>❌ {data.pages_error}</div>
        ) : !data?.pages.length ? (
          <div style={S.warnBox}>
            {loading
              ? "جاري التحميل…"
              : "التطبيق مش شايف أي صفحة بالحساب ده. يعني الصفحة مش مربوطة بالتطبيق — حتى لو ظاهرة في إعدادات البيزنس. اتأكد إنك سجّلت بحساب أدمن على الصفحة، وإن الصفحة مضافة لنفس البيزنس."}
          </div>
        ) : (
          <div style={{ display: "grid", gap: 8 }}>
            {data.pages.map((p) => (
              <div key={p.page_id} style={S.row}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 800, color: "#0f2c52" }}>{p.page_name}</div>
                  <div style={{ fontSize: 11.5, color: "#5b6472" }}>
                    {p.category || "صفحة"} · <span style={{ direction: "ltr", unicodeBidi: "embed" }}>{p.page_id}</span>
                  </div>
                  <div style={{ fontSize: 11.5, marginTop: 3 }}>
                    {p.instagram_username ? (
                      <span style={{ color: "#137a3f" }}>
                        📷 انستجرام مربوط: <span style={{ direction: "ltr", unicodeBidi: "embed" }}>@{p.instagram_username}</span>
                      </span>
                    ) : (
                      <span style={{ color: "#b45309" }}>
                        ⚠️ مفيش انستجرام مربوط بالصفحة دي — اربطه من إعدادات الصفحة
                      </span>
                    )}
                  </div>
                  {!p.can_message ? (
                    <div style={{ fontSize: 11.5, color: "#b42318", marginTop: 3 }}>
                      ⚠️ الحساب ده مالوش صلاحية المراسلة على الصفحة (MESSAGING)
                    </div>
                  ) : null}
                </div>
                <select
                  style={S.select}
                  value={picked[p.page_id] ?? p.linked?.brand ?? ""}
                  onChange={(e) => setPicked((x) => ({ ...x, [p.page_id]: e.target.value }))}
                >
                  <option value="">— البراند —</option>
                  {BRANDS.map((b) => (
                    <option key={b.value} value={b.value}>
                      {b.label}
                    </option>
                  ))}
                </select>
                {p.linked && (picked[p.page_id] ?? p.linked.brand) === p.linked.brand ? (
                  <>
                    <span style={S.pillOk}>مربوط ✅</span>
                    <button style={S.btnSmall} disabled={busy === p.page_id} onClick={() => void unlink(p)}>
                      {busy === p.page_id ? "…" : "فصل"}
                    </button>
                  </>
                ) : (
                  <button style={S.btnSmallGold} disabled={busy === p.page_id} onClick={() => void link(p)}>
                    {busy === p.page_id ? "…" : p.linked ? "حفظ البراند" : "ربط"}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Step 3 — what still has to happen before customers reach us */}
      <div style={S.card}>
        <b style={{ color: "#0f2c52" }}>٣) باقي الخطوات</b>
        <ul style={S.list}>
          <li>
            الربط هنا بيخلي رسايل الماسنجر توصل للسيستم. <b>لسه فاضل</b> إن الرسايل تتوزّع على الموظفين
            وتظهر في Mega Chat — دي الخطوة اللي بعد كده.
          </li>
          <li>
            قبل الموافقة من ميتا على صلاحية <b>pages_messaging</b>، الصفحة بتستقبل رسايل من{" "}
            <b>أدمنز التطبيق والـ testers فقط</b> — مش من عملاء حقيقيين. فالتجربة تتعمل من حسابك.
          </li>
          <li>
            الرد على الماسنجر محدود <b>24 ساعة</b> من آخر رسالة للعميل (أو 7 أيام بصلاحية Human Agent)،
            وبعدها مفيش رد ممكن. ومش ممكن تبدأ محادثة مع عميل جديد — لازم هو يكلمك الأول.
          </li>
        </ul>
        {data?.linked_pages?.length ? (
          <div style={{ marginTop: 10, fontSize: 12.5, color: "#5b6472" }}>
            <b style={{ color: "#0f2c52" }}>المربوط حاليًا:</b>{" "}
            {data.linked_pages
              .map((p) => `${p.page_name} → ${p.brand}${p.instagram_username ? ` (+@${p.instagram_username})` : ""}`)
              .join(" · ")}
          </div>
        ) : null}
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
  warnBox: { background: "#fff8e6", border: "1px solid #f0d9a8", borderRadius: 10, padding: "10px 12px", fontSize: 13, color: "#7a5a12", lineHeight: 1.7, marginTop: 8 },
  hint: { marginTop: 10, fontSize: 12, color: "#5b6472", lineHeight: 1.7 },
  code: { direction: "ltr", unicodeBidi: "embed", background: "#fff", border: "1px solid #e4e7ec", borderRadius: 8, padding: "6px 10px", marginTop: 4, fontFamily: "monospace", fontSize: 12 },
  list: { margin: "8px 0 0", paddingInlineStart: 20, color: "#5b6472", fontSize: 13, lineHeight: 1.9 },
  inner: { background: "#fff", border: "1px solid #e4e7ec", borderRadius: 10, padding: "10px 12px", marginTop: 8 },
  input: { flex: 1, minWidth: 260, border: "1px solid #cfd6e0", borderRadius: 8, padding: "8px 10px", fontSize: 13, direction: "ltr", unicodeBidi: "embed" },
  summary: { cursor: "pointer", color: "#5b6472", fontSize: 12.5, fontWeight: 700 },
};
