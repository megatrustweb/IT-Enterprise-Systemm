"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Globe, Hash, Loader2, QrCode, RefreshCw, RotateCcw, Smartphone, Sparkles, XCircle } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

type Mode = "qr" | "code";

type QrState = {
  connected: boolean;
  exists: boolean;
  state: string;
  qr: string | null;
  ownerJid: string | null;
};

// Each product line runs a POOL of 3 numbers (Birdie & Melsya share the Saudi pool)
// so sending spreads across numbers and one ban doesn't take the line down.
const brands: { key: string; ar: string; en: string; flag: string; dial: string; countryAr: string; countryEn: string }[] = [
  { key: "sanad", ar: "سند — مصر #1", en: "Sanad — Egypt #1", flag: "🇪🇬", dial: "20", countryAr: "مصري", countryEn: "Egyptian" },
  { key: "sanad_2", ar: "سند — مصر #2", en: "Sanad — Egypt #2", flag: "🇪🇬", dial: "20", countryAr: "مصري", countryEn: "Egyptian" },
  { key: "sanad_3", ar: "سند — مصر #3", en: "Sanad — Egypt #3", flag: "🇪🇬", dial: "20", countryAr: "مصري", countryEn: "Egyptian" },
  { key: "birdie", ar: "بيردي/ميليسا — السعودية #1", en: "Birdie/Melsya — KSA #1", flag: "🇸🇦", dial: "966", countryAr: "سعودي", countryEn: "Saudi" },
  { key: "birdie_2", ar: "بيردي/ميليسا — السعودية #2", en: "Birdie/Melsya — KSA #2", flag: "🇸🇦", dial: "966", countryAr: "سعودي", countryEn: "Saudi" },
  { key: "birdie_3", ar: "بيردي/ميليسا — السعودية #3", en: "Birdie/Melsya — KSA #3", flag: "🇸🇦", dial: "966", countryAr: "سعودي", countryEn: "Saudi" },
  { key: "uae", ar: "الإمارات", en: "UAE", flag: "🇦🇪", dial: "971", countryAr: "إماراتي", countryEn: "Emirati" },
];

export function WhatsAppNumbersManager() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);

  const [active, setActive] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("qr");
  const [states, setStates] = useState<Record<string, QrState>>({});
  const [loading, setLoading] = useState<Record<string, boolean>>({});
  const [phoneInputs, setPhoneInputs] = useState<Record<string, string>>({});
  const [pairingCodes, setPairingCodes] = useState<Record<string, string>>({});
  const [codeBusy, setCodeBusy] = useState(false);
  const pollRef = useRef<number | null>(null);

  // Static proxy per number (anti-ban).
  type ProxyForm = { host: string; port: string; protocol: string; username: string; password: string };
  const emptyProxy: ProxyForm = { host: "", port: "", protocol: "http", username: "", password: "" };
  const [proxyOpen, setProxyOpen] = useState<Record<string, boolean>>({});
  const [proxyForm, setProxyForm] = useState<Record<string, ProxyForm>>({});
  const [proxyEnabled, setProxyEnabled] = useState<Record<string, boolean>>({});
  const [proxyBusy, setProxyBusy] = useState<Record<string, boolean>>({});
  const [proxyMsg, setProxyMsg] = useState<Record<string, string>>({});

  const fetchProxy = useCallback(async (brand: string) => {
    try {
      const res = await fetch(`/api/whatsapp/evolution/proxy?instance=${brand}`);
      const json = await res.json();
      if (json.ok) {
        setProxyEnabled((p) => ({ ...p, [brand]: Boolean(json.enabled) }));
        setProxyForm((p) => ({
          ...p,
          [brand]: {
            host: json.host || "",
            port: json.port || "",
            protocol: json.protocol || "http",
            username: json.username || "",
            password: "",
          },
        }));
      }
    } catch {
      /* ignore */
    }
  }, []);

  async function saveProxy(brand: string) {
    const f = proxyForm[brand] || emptyProxy;
    setProxyBusy((p) => ({ ...p, [brand]: true }));
    setProxyMsg((p) => ({ ...p, [brand]: "" }));
    try {
      const res = await fetch("/api/whatsapp/evolution/proxy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instance: brand, enabled: true, ...f }),
      });
      const json = await res.json();
      setProxyMsg((p) => ({ ...p, [brand]: json.ok ? t("✅ اتحفظ — الرقم بيعيد الاتصال عبر البروكسي", "✅ Saved — reconnecting via proxy") : json.error || t("فشل", "Failed") }));
      if (json.ok) setProxyEnabled((p) => ({ ...p, [brand]: true }));
    } catch {
      setProxyMsg((p) => ({ ...p, [brand]: t("خطأ", "Error") }));
    } finally {
      setProxyBusy((p) => ({ ...p, [brand]: false }));
    }
  }

  async function disableProxy(brand: string) {
    setProxyBusy((p) => ({ ...p, [brand]: true }));
    try {
      await fetch("/api/whatsapp/evolution/proxy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instance: brand, enabled: false }),
      });
      setProxyEnabled((p) => ({ ...p, [brand]: false }));
      setProxyMsg((p) => ({ ...p, [brand]: t("اتوقف", "Disabled") }));
    } finally {
      setProxyBusy((p) => ({ ...p, [brand]: false }));
    }
  }

  // Poll connection state (no number -> also returns the QR image).
  const fetchState = useCallback(async (brand: string) => {
    setLoading((p) => ({ ...p, [brand]: true }));
    try {
      const res = await fetch(`/api/whatsapp/evolution/qr?instance=${brand}`);
      const json = await res.json();
      if (json.ok) {
        setStates((p) => ({
          ...p,
          [brand]: {
            connected: json.connected,
            exists: json.exists,
            state: json.state,
            qr: json.qr,
            ownerJid: json.ownerJid,
          },
        }));
        if (json.connected) setPairingCodes((p) => ({ ...p, [brand]: "" }));
      }
    } catch {
      /* ignore */
    } finally {
      setLoading((p) => ({ ...p, [brand]: false }));
    }
  }, []);

  useEffect(() => {
    brands.forEach((b) => {
      fetchState(b.key);
      fetchProxy(b.key);
    });
  }, [fetchState, fetchProxy]);

  useEffect(() => {
    if (pollRef.current) window.clearInterval(pollRef.current);
    if (!active) return;
    pollRef.current = window.setInterval(() => {
      if (states[active]?.connected) return;
      fetchState(active);
    }, 4000);
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [active, states, fetchState]);

  async function ensureInstance(brand: string) {
    await fetch("/api/whatsapp/evolution/qr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ instance: brand }),
    }).catch(() => null);
  }

  async function connectQr(brand: string) {
    setActive(brand);
    setMode("qr");
    setLoading((p) => ({ ...p, [brand]: true }));
    await ensureInstance(brand);
    await fetchState(brand);
  }

  async function changeNumber(brand: string) {
    const ok = window.confirm(
      isAr
        ? "تغيير الرقم هيفصل الرقم الحالي ويبدأ من جديد (QR لرقم جديد). متأكد؟"
        : "Changing the number will disconnect the current one and start fresh (QR for a new number). Continue?",
    );
    if (!ok) return;
    setLoading((p) => ({ ...p, [brand]: true }));
    setPairingCodes((p) => ({ ...p, [brand]: "" }));
    try {
      await fetch("/api/whatsapp/evolution/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instance: brand }),
      });
      setActive(brand);
      setMode("qr");
      await fetchState(brand);
    } catch {
      /* ignore */
    } finally {
      setLoading((p) => ({ ...p, [brand]: false }));
    }
  }

  async function getPairingCode(brand: string) {
    const number = (phoneInputs[brand] || "").replace(/\D/g, "");
    if (number.length < 8) return;
    setActive(brand);
    setMode("code");
    setCodeBusy(true);
    try {
      await ensureInstance(brand);
      const res = await fetch(`/api/whatsapp/evolution/qr?instance=${brand}&number=${number}`);
      const json = await res.json();
      if (json.ok && json.pairingCode) {
        setPairingCodes((p) => ({ ...p, [brand]: String(json.pairingCode) }));
      }
    } catch {
      /* ignore */
    } finally {
      setCodeBusy(false);
    }
  }

  return (
    <div className="space-y-6" dir={isAr ? "rtl" : "ltr"}>
      <section className="rounded-3xl border border-violet-200 bg-violet-50/80 p-6 shadow-[0_22px_60px_rgba(15,23,42,0.09)]">
        <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-violet-200 bg-violet-100 px-3 py-1 text-xs font-black uppercase tracking-[0.18em] text-violet-900">
          <Sparkles className="h-3.5 w-3.5" />
          WHATSAPP NUMBERS
        </p>
        <h1 className="text-3xl font-black tracking-normal text-slate-950 sm:text-4xl">
          {t("توصيل أرقام الواتساب", "WhatsApp Numbers")}
        </h1>
        <p className="mt-3 max-w-3xl text-sm font-semibold leading-7 text-slate-700">
          {t(
            "وصّل كل رقم بمسح QR أو بكود ربط من 8 حروف تكتبه في الواتساب — مرة واحدة. الحالة بتتحدّث تلقائياً.",
            "Connect each number by scanning a QR or entering an 8-char pairing code once. Status updates automatically.",
          )}
        </p>
      </section>

      <div className="grid gap-4 md:grid-cols-3">
        {brands.map((b) => {
          const st = states[b.key];
          const busy = loading[b.key];
          const connected = st?.connected;
          const isActive = active === b.key;
          const code = pairingCodes[b.key];
          const pf = proxyForm[b.key] || emptyProxy;
          const setPf = (patch: Partial<ProxyForm>) =>
            setProxyForm((p) => ({ ...p, [b.key]: { ...(p[b.key] || emptyProxy), ...patch } }));
          return (
            <div key={b.key} className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_18px_42px_rgba(15,23,42,0.07)]">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-2xl">{b.flag}</span>
                  <div>
                    <p className="text-base font-black text-slate-900">{t(b.ar, b.en)}</p>
                    <p className="font-mono text-[11px] text-slate-400">instance: {b.key}</p>
                  </div>
                </div>
                <button onClick={() => fetchState(b.key)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
                  <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} />
                </button>
              </div>

              <div className="mt-3">
                {connected ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" />{t("متصل", "Connected")}
                  </span>
                ) : isActive ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-700">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />{t("في انتظار التوصيل...", "Waiting to connect...")}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-500">
                    <XCircle className="h-3.5 w-3.5" />{t("غير متصل", "Not connected")}
                  </span>
                )}
              </div>

              {connected && st?.ownerJid && (
                <p className="mt-3 flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm font-bold text-slate-700" dir="ltr">
                  <Smartphone className="h-4 w-4 text-emerald-600" />+{String(st.ownerJid).replace(/@.*/, "")}
                </p>
              )}

              {connected && (
                <button
                  onClick={() => changeNumber(b.key)}
                  disabled={busy}
                  className="mt-3 inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 py-2.5 text-sm font-bold text-slate-600 transition hover:border-amber-300 hover:text-amber-700 disabled:opacity-50"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
                  {t("تغيير الرقم", "Change number")}
                </button>
              )}

              {!connected && (
                <>
                  {/* Mode toggle */}
                  <div className="mt-4 flex gap-1 rounded-xl bg-slate-100 p-1">
                    <button
                      onClick={() => void connectQr(b.key)}
                      className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition ${isActive && mode === "qr" ? "bg-white text-violet-700 shadow-sm" : "text-slate-500"}`}
                    >
                      <QrCode className="h-3.5 w-3.5" />QR
                    </button>
                    <button
                      onClick={() => { setActive(b.key); setMode("code"); }}
                      className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition ${isActive && mode === "code" ? "bg-white text-violet-700 shadow-sm" : "text-slate-500"}`}
                    >
                      <Hash className="h-3.5 w-3.5" />{t("كود الربط", "Pairing code")}
                    </button>
                  </div>

                  {/* QR mode */}
                  {isActive && mode === "qr" && (
                    <div className="mt-4 flex flex-col items-center rounded-xl border border-slate-100 bg-slate-50 p-4">
                      {st?.qr ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={st.qr} alt="WhatsApp QR" className="h-52 w-52 rounded-lg bg-white p-2" />
                      ) : (
                        <div className="flex h-52 w-52 items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-slate-400" /></div>
                      )}
                      <p className="mt-3 text-center text-xs font-semibold text-slate-500">
                        {t("واتساب ← الأجهزة المرتبطة ← ربط جهاز ← امسح الكود", "WhatsApp → Linked devices → Link a device → scan")}
                      </p>
                    </div>
                  )}

                  {/* Pairing-code mode */}
                  {isActive && mode === "code" && (
                    <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50 p-4">
                      <label className="block">
                        <span className="mb-1.5 block text-[11px] font-black uppercase tracking-wide text-slate-500">
                          {t("رقم الواتساب (بمفتاح الدولة)", "WhatsApp number (with country code)")}
                        </span>
                        <input
                          value={phoneInputs[b.key] ?? b.dial}
                          onChange={(e) => setPhoneInputs((p) => ({ ...p, [b.key]: e.target.value.replace(/[^\d]/g, "") }))}
                          placeholder={`${b.dial}xxxxxxxxx`}
                          dir="ltr"
                          inputMode="tel"
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 font-mono text-sm font-bold text-slate-800 outline-none focus:border-violet-300"
                        />
                      </label>
                      <button
                        onClick={() => getPairingCode(b.key)}
                        disabled={codeBusy || (phoneInputs[b.key] || "").replace(/\D/g, "").length < 8}
                        className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-violet-600 py-2.5 text-sm font-black text-white transition hover:bg-violet-700 disabled:opacity-50"
                      >
                        {codeBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Hash className="h-4 w-4" />}
                        {t("احصل على كود الربط", "Get pairing code")}
                      </button>
                      {code && (
                        <div className="mt-3 text-center">
                          <p className="text-[11px] font-bold text-slate-500">{t("اكتب الكود ده في الواتساب:", "Enter this code in WhatsApp:")}</p>
                          <p dir="ltr" className="mt-1 rounded-lg bg-white px-3 py-2 font-mono text-2xl font-black tracking-[0.3em] text-violet-700">{code}</p>
                          <p className="mt-1 text-[10px] text-slate-400">{t("واتساب ← الأجهزة المرتبطة ← ربط برقم الهاتف", "WhatsApp → Linked devices → Link with phone number")}</p>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              {/* Static proxy (anti-ban) */}
              <div className="mt-4 border-t border-slate-100 pt-3">
                <button
                  onClick={() => setProxyOpen((p) => ({ ...p, [b.key]: !p[b.key] }))}
                  className="flex w-full items-center justify-between text-xs font-bold text-slate-500 hover:text-slate-700"
                >
                  <span className="flex items-center gap-1.5">
                    <Globe className="h-3.5 w-3.5" />
                    {t("بروكسي ثابت", "Static proxy")}
                  </span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] ${proxyEnabled[b.key] ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-400"}`}>
                    {proxyEnabled[b.key] ? t("مفعّل", "On") : t("متوقف", "Off")}
                  </span>
                </button>

                {proxyOpen[b.key] && (
                  <div className="mt-2 space-y-2">
                    <div className="grid grid-cols-[1fr_5rem] gap-2">
                      <input value={pf.host} onChange={(e) => setPf({ host: e.target.value })} placeholder={t(`host (بروكسي ${b.countryAr})`, `host (${b.countryEn} proxy)`)} dir="ltr" className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-mono outline-none focus:border-violet-300" />
                      <input value={pf.port} onChange={(e) => setPf({ port: e.target.value.replace(/\D/g, "") })} placeholder="port" dir="ltr" className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-mono outline-none focus:border-violet-300" />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input value={pf.username} onChange={(e) => setPf({ username: e.target.value })} placeholder="username" dir="ltr" className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-mono outline-none focus:border-violet-300" />
                      <input value={pf.password} onChange={(e) => setPf({ password: e.target.value })} placeholder="password" type="password" dir="ltr" className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-mono outline-none focus:border-violet-300" />
                    </div>
                    <select value={pf.protocol} onChange={(e) => setPf({ protocol: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-bold outline-none focus:border-violet-300">
                      <option value="http">HTTP</option>
                      <option value="socks5">SOCKS5</option>
                    </select>
                    <div className="flex gap-2">
                      <button onClick={() => saveProxy(b.key)} disabled={proxyBusy[b.key]} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-violet-600 py-2 text-xs font-black text-white hover:bg-violet-700 disabled:opacity-50">
                        {proxyBusy[b.key] ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Globe className="h-3.5 w-3.5" />}
                        {t("حفظ البروكسي", "Save proxy")}
                      </button>
                      {proxyEnabled[b.key] && (
                        <button onClick={() => disableProxy(b.key)} disabled={proxyBusy[b.key]} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-500 hover:bg-slate-50">
                          {t("إيقاف", "Off")}
                        </button>
                      )}
                    </div>
                    {proxyMsg[b.key] && <p className="text-[11px] font-bold text-slate-500">{proxyMsg[b.key]}</p>}
                    <p className="text-[10px] text-slate-400">
                      {t(`استخدم بروكسي Residential/Mobile ${b.countryAr} ثابت (Sticky) — مش Datacenter.`, `Use a STATIC ${b.countryEn} residential/mobile proxy (sticky) — not datacenter.`)}
                    </p>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
