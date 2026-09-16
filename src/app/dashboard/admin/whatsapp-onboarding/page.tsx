"use client";

import { useCallback, useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { useRouter } from "next/navigation";

/* ------------------------------------------------------------------ */
/*  Admin-only — WhatsApp Embedded Signup (Coexistence)                */
/*  Runs Meta's onboarding popup so a number that is ALREADY live on   */
/*  the WhatsApp Business app can also be connected to the Cloud API   */
/*  (it stays on the phone) and sync its contacts + chat history.      */
/*  Meta hands back the WABA id + Phone Number ID, shown below so we   */
/*  can register the line in the system.                               */
/* ------------------------------------------------------------------ */

const APP_ID = "1565941428557156";
const CONFIG_ID = "1399978961502429";
const GRAPH_VERSION = "v21.0";

type SessionInfo = {
  phone_number_id?: string;
  waba_id?: string;
  business_id?: string;
  event?: string;
  error_message?: string;
  current_step?: string;
};

declare global {
  interface Window {
    FB?: {
      init: (o: Record<string, unknown>) => void;
      login: (cb: (r: unknown) => void, o: Record<string, unknown>) => void;
    };
    fbAsyncInit?: () => void;
  }
}

export default function WhatsAppOnboardingPage() {
  const router = useRouter();
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [sdkReady, setSdkReady] = useState(false);
  const [info, setInfo] = useState<SessionInfo | null>(null);
  const [code, setCode] = useState<string>("");
  const [log, setLog] = useState<string[]>([]);

  const push = useCallback((line: string) => {
    setLog((prev) => [...prev, `${new Date().toLocaleTimeString()} — ${line}`]);
  }, []);

  useEffect(() => {
    const role = typeof window !== "undefined" ? localStorage.getItem("user_role") : null;
    setAuthorized(role === "admin");
  }, []);

  // Load Meta's JS SDK once.
  useEffect(() => {
    if (!authorized) return;
    if (window.FB) {
      setSdkReady(true);
      return;
    }
    window.fbAsyncInit = () => {
      window.FB?.init({ appId: APP_ID, cookie: true, xfbml: true, version: GRAPH_VERSION });
      setSdkReady(true);
      push("Meta SDK جاهز");
    };
    const s = document.createElement("script");
    s.src = "https://connect.facebook.net/en_US/sdk.js";
    s.async = true;
    s.defer = true;
    s.crossOrigin = "anonymous";
    document.body.appendChild(s);
  }, [authorized, push]);

  // Meta posts the onboarding result (WABA + phone number id) back to this window.
  useEffect(() => {
    if (!authorized) return;
    const onMessage = (event: MessageEvent) => {
      if (!/facebook\.com$/.test(new URL(event.origin).hostname)) return;
      try {
        const data = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
        if (data?.type !== "WA_EMBEDDED_SIGNUP") return;
        const d = (data.data || {}) as SessionInfo;
        setInfo((prev) => ({ ...(prev || {}), ...d, event: data.event }));
        push(`حدث من ميتا: ${data.event || "?"} ${d.current_step ? `(${d.current_step})` : ""}`);
        if (d.error_message) push(`خطأ من ميتا: ${d.error_message}`);
      } catch {
        /* not our message */
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [authorized, push]);

  function launch() {
    if (!window.FB) {
      push("SDK لسه بيحمّل — استنى ثانية وحاول تاني");
      return;
    }
    setInfo(null);
    setCode("");
    push("فتح نافذة ميتا…");
    window.FB.login(
      (response: unknown) => {
        const r = response as { authResponse?: { code?: string }; status?: string };
        if (r?.authResponse?.code) {
          setCode(r.authResponse.code);
          push("تم الربط ✅ — رجع كود التفويض");
        } else {
          push(`انتهت النافذة بدون ربط (${r?.status || "cancelled"})`);
        }
      },
      {
        config_id: CONFIG_ID,
        response_type: "code",
        override_default_response_type: true,
        extras: {
          setup: {},
          // Coexistence: onboard a number that stays on the WhatsApp Business app.
          featureType: "whatsapp_business_app_onboarding",
          sessionInfoVersion: "3",
        },
      },
    );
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

  return (
    <div dir="rtl" style={S.wrap}>
      <h1 style={S.h1}>ربط رقم واتساب بميتا (Coexistence)</h1>
      <p style={S.sub}>
        يربط رقمًا شغّالًا على تطبيق واتساب بيزنس بالـCloud API مع بقائه على الموبايل، ويزامن جهات
        الاتصال والمحادثات (حتى ٦ شهور).
      </p>

      <div style={S.card}>
        <b style={{ color: "#0f2c52" }}>قبل الضغط — تأكد من:</b>
        <ul style={S.list}>
          <li>موبايل الدعم معاك وتطبيق واتساب بيزنس محدّث لآخر إصدار.</li>
          <li>الرقم القديم (غير المفعّل) اتشال من الـWABA.</li>
          <li>هتسجّل دخول بحساب ميتا اللي بيملك الـBusiness.</li>
          <li>في الخطوة الأخيرة هتمسح <b>QR</b> من: واتساب بيزنس ← الإعدادات ← الأجهزة المرتبطة.</li>
        </ul>
      </div>

      <button style={{ ...S.btnGold, opacity: sdkReady ? 1 : 0.6 }} onClick={launch} disabled={!sdkReady}>
        {sdkReady ? "🔗 ابدأ ربط الرقم" : "جاري تحميل ميتا…"}
      </button>

      {info || code ? (
        <div style={S.result}>
          <b style={{ color: "#137a3f" }}>نتيجة الربط — ابعت البيانات دي للمطوّر:</b>
          <div style={S.kv}><span>WABA ID</span><b>{info?.waba_id || "—"}</b></div>
          <div style={S.kv}><span>Phone Number ID</span><b>{info?.phone_number_id || "—"}</b></div>
          <div style={S.kv}><span>Business ID</span><b>{info?.business_id || "—"}</b></div>
          <div style={S.kv}><span>Auth code</span><b style={{ wordBreak: "break-all" }}>{code || "—"}</b></div>
          <button
            style={S.btnGhost}
            onClick={() =>
              void navigator.clipboard.writeText(
                `waba_id=${info?.waba_id || ""}\nphone_number_id=${info?.phone_number_id || ""}\nbusiness_id=${info?.business_id || ""}\ncode=${code}`,
              )
            }
          >
            نسخ الكل
          </button>
        </div>
      ) : null}

      <div style={S.logBox}>
        <b style={{ color: "#5b6472", fontSize: 12 }}>سجل الخطوات</b>
        {log.length === 0 ? (
          <div style={{ color: "#9aa3b0", fontSize: 12 }}>— لسه مفيش —</div>
        ) : (
          log.map((l, i) => (
            <div key={i} style={{ fontSize: 12, color: "#5b6472" }}>
              {l}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

const S: Record<string, CSSProperties> = {
  wrap: { maxWidth: 820, margin: "0 auto", padding: 4 },
  gate: { textAlign: "center", padding: "80px 20px", maxWidth: 460, margin: "0 auto" },
  h1: { margin: 0, color: "#0f2c52", fontSize: 22, fontWeight: 900 },
  sub: { margin: "6px 0 14px", color: "#5b6472", fontSize: 13.5, lineHeight: 1.7 },
  card: { border: "1px solid #e4e7ec", background: "#f7f9fc", borderRadius: 12, padding: "12px 16px", marginBottom: 14 },
  list: { margin: "8px 0 0", paddingInlineStart: 18, color: "#1f2937", fontSize: 13, lineHeight: 2 },
  btnGold: { background: "#c9a24b", color: "#0f2c52", border: "none", borderRadius: 12, padding: "13px 26px", fontWeight: 900, fontSize: 15, cursor: "pointer" },
  btnGhost: { background: "#fff", color: "#0f2c52", border: "1px solid #cfd6e0", borderRadius: 10, padding: "8px 14px", fontWeight: 700, cursor: "pointer", marginTop: 10 },
  result: { marginTop: 16, border: "2px solid #c9a24b", background: "#fffdf7", borderRadius: 12, padding: "12px 16px" },
  kv: { display: "flex", justifyContent: "space-between", gap: 12, padding: "6px 0", borderBottom: "1px solid #eee", fontSize: 13, direction: "ltr", textAlign: "left" },
  logBox: { marginTop: 16, border: "1px solid #e4e7ec", borderRadius: 12, padding: "10px 14px", background: "#fff", display: "grid", gap: 4 },
};
