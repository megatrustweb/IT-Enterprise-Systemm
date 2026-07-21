"use client";

/**
 * MegaTrust Support — the mobile app.
 *
 * A single self-contained, WhatsApp-style client for support agents: sign in,
 * see only the support conversations, reply. It runs standalone (no dashboard
 * shell) so it can be wrapped as an Android APK. All data goes through the same
 * session-guarded APIs the web inbox uses, so the support isolation and the live
 * per-conversation lock apply here exactly as they do on desktop.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  ArrowRight,
  Check,
  CheckCheck,
  Loader2,
  Lock,
  LogOut,
  Paperclip,
  RefreshCw,
  Search,
  Send,
  Users,
} from "lucide-react";
import { WhatsAppMessageMedia, type MessageMedia } from "@/components/whatsapp-message-media";
import { buildWhatsAppMediaAttachment, type WhatsAppMediaAttachment } from "@/lib/whatsapp-media-utils";
import { VoiceRecorderButton } from "@/components/VoiceRecorderButton";

const SUPPORT_TEAM = "birdie_support";

type Me = {
  username: string;
  displayName: string;
  role: string | null;
  /** call_center | moderation | birdie_support (from the signed session). */
  team: string | null;
  /** sanad | birdie | melsya | uae — the agent's default sending line. */
  brand: string | null;
  agentRole: string | null;
};

/** Which line a conversation belongs to; used to send the reply back out on it. */
type Conversation = {
  phone: string;
  customer_name: string | null;
  last_message: string;
  last_message_at: string | null;
  unread_count: number;
  instance?: string | null;
  line_brand?: string | null;
  is_group?: boolean;
  locked_by?: string | null;
  locked_by_name?: string | null;
};

/** Header label + how to scope the inbox for whoever signed in. */
function scopeFor(me: Me): { title: string; team: string | null; isSupport: boolean; isManager: boolean } {
  const team = (me.team || "").toLowerCase();
  const isManager =
    me.role === "admin" ||
    me.role === "manager" ||
    me.agentRole === "manager" ||
    me.agentRole === "supervisor";
  if (team === "birdie_support") return { title: "الدعم الفني — بيردي", team: "birdie_support", isSupport: true, isManager };
  if (team === "moderation") return { title: "الموديريشن", team: "moderation", isSupport: false, isManager };
  // Call-center + everyone else: own conversations (or everything, for a manager).
  return { title: isManager ? "كل المحادثات" : "محادثاتي", team: null, isSupport: false, isManager };
}

type ThreadMessage = {
  id: string;
  body: string;
  created_at: string;
  direction: string;
  status?: string | null;
  wa_message_id?: string | null;
  raw_payload?: { media?: MessageMedia; media_kind?: string; media_data_url?: string } | null;
};

function timeLabel(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" });
  const yst = new Date(now);
  yst.setDate(now.getDate() - 1);
  if (d.toDateString() === yst.toDateString()) return "أمس";
  return d.toLocaleDateString("ar-EG", { day: "2-digit", month: "2-digit" });
}

/** VAPID public key (base64url) → the Uint8Array the Push API wants. */
function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Request permission, subscribe to push, and register the subscription server-side. */
async function subscribeToPush() {
  try {
    const vapid = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (!vapid || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return;

    const permission = await Notification.requestPermission();
    if (permission !== "granted") return;

    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapid) as unknown as BufferSource,
      });
    }
    await fetch("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subscription: sub }),
    });
  } catch {
    /* notifications are best-effort */
  }
}

function avatarColor(seed: string): string {
  const colors = ["#0b6b5e", "#1f7a5a", "#2a6f97", "#6a4c93", "#9c6644", "#7d4f50", "#4a6572"];
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 997;
  return colors[h % colors.length];
}

export function MobileSupportApp() {
  const [booting, setBooting] = useState(true);
  const [me, setMe] = useState<Me | null>(null);
  const [screen, setScreen] = useState<"list" | "chat">("list");

  // login
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState("");

  // list
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [search, setSearch] = useState("");
  const [listTab, setListTab] = useState<"chats" | "groups">("chats");

  // chat
  const [active, setActive] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [loadingThread, setLoadingThread] = useState(false);
  const [composer, setComposer] = useState("");
  const [attachment, setAttachment] = useState<WhatsAppMediaAttachment | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [lock, setLock] = useState<{ held: boolean; byName: string | null } | null>(null);
  const lockedByOther = Boolean(lock && !lock.held);

  const threadRef = useRef<HTMLDivElement>(null);
  const activePhoneRef = useRef<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Register the service worker so the app is installable / launchable as a PWA.
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/m" }).catch(() => null);
    }
  }, []);

  // Once signed in, ask for notification permission and subscribe to Web Push so
  // the server can alert this device to new messages even when the app is closed.
  useEffect(() => {
    if (!me) return;
    void subscribeToPush();
  }, [me]);

  /* --------------------------------- auth --------------------------------- */

  const loadMe = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/session", { cache: "no-store" });
      const json = await res.json();
      if (json.authenticated) {
        setMe({
          username: json.username,
          displayName: json.displayName || json.username,
          role: json.role ?? null,
          team: json.team ?? null,
          brand: json.brand ?? null,
          agentRole: json.agentRole ?? null,
        });
      } else {
        setMe(null);
      }
    } catch {
      setMe(null);
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    void loadMe();
  }, [loadMe]);

  async function doLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password) return;
    setLoginBusy(true);
    setLoginError("");
    try {
      const res = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setLoginError("اسم المستخدم أو كلمة المرور غير صحيحة");
        return;
      }
      setPassword("");
      await loadMe();
    } catch {
      setLoginError("تعذّر الاتصال — تأكد من الإنترنت");
    } finally {
      setLoginBusy(false);
    }
  }

  async function doLogout() {
    await fetch("/api/auth/session", { method: "DELETE" }).catch(() => null);
    setMe(null);
    setScreen("list");
    setActive(null);
    setConversations([]);
  }

  /* --------------------------------- list --------------------------------- */

  const loadList = useCallback(async () => {
    if (!me) return;
    const scope = scopeFor(me);
    const params = new URLSearchParams({ all: "1", limit: "500" });
    if (scope.team) params.set("team", scope.team);
    try {
      // The API is authoritative: it downgrades all=1 to own-conversations for a
      // non-manager, gates the support line, and excludes support for everyone else.
      const res = await fetch(`/api/whatsapp/inbox?${params.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (json.ok) setConversations(json.conversations || []);
    } catch {
      /* ignore */
    } finally {
      setLoadingList(false);
    }
  }, [me]);

  useEffect(() => {
    if (!me) return;
    void loadList();
    const id = window.setInterval(() => {
      if (activePhoneRef.current === null) void loadList();
    }, 12000);
    return () => window.clearInterval(id);
  }, [me, loadList]);

  // Deep link from a tapped notification (/m?phone=…) — open that chat once loaded.
  const deepLinkedRef = useRef(false);
  useEffect(() => {
    if (deepLinkedRef.current || !conversations.length) return;
    const phone = new URLSearchParams(window.location.search).get("phone");
    if (!phone) return;
    const target = conversations.find((c) => c.phone === phone || c.phone.replace(/\D/g, "") === phone.replace(/\D/g, ""));
    if (target) {
      deepLinkedRef.current = true;
      openChat(target);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversations]);

  /* --------------------------------- chat --------------------------------- */

  async function callLock(phone: string, instance: string, action: "acquire" | "heartbeat" | "release") {
    try {
      const res = await fetch("/api/whatsapp/lock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, instance, action }),
      });
      return (await res.json()) as { ok: boolean; held?: boolean; lockedByName?: string | null };
    } catch {
      return { ok: false };
    }
  }

  const loadThread = useCallback(async (phone: string, background = false) => {
    if (!background) setLoadingThread(true);
    // Only the support workspace asks for the support half of a thread; the server
    // verifies the session before honouring it either way.
    const scopeQ = me && scopeFor(me).isSupport ? `&scope=${SUPPORT_TEAM}` : "";
    try {
      const res = await fetch(
        `/api/whatsapp/history/messages?phone=${encodeURIComponent(phone)}${scopeQ}`,
        { cache: "no-store" },
      );
      const json = await res.json();
      if (json.ok && activePhoneRef.current === phone) {
        setMessages(json.messages || []);
        requestAnimationFrame(() => threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight }));
      }
    } catch {
      /* ignore */
    } finally {
      if (!background) setLoadingThread(false);
    }
  }, []);

  function openChat(c: Conversation) {
    setActive(c);
    activePhoneRef.current = c.phone;
    setScreen("chat");
    setMessages([]);
    setComposer("");
    setAttachment(null);
    setSendError("");
    setLock(null);
    setConversations((prev) => prev.map((x) => (x.phone === c.phone ? { ...x, unread_count: 0 } : x)));
    void loadThread(c.phone);
    void callLock(c.phone, c.instance || "", "acquire").then((r) => {
      if (activePhoneRef.current === c.phone && r.ok) setLock({ held: Boolean(r.held), byName: r.lockedByName ?? null });
    });
  }

  function closeChat() {
    const phone = activePhoneRef.current;
    const inst = active?.instance || "";
    if (phone) void callLock(phone, inst, "release");
    activePhoneRef.current = null;
    setScreen("list");
    setActive(null);
    setMessages([]);
    setLock(null);
    void loadList();
  }

  // Heartbeat + poll the open thread.
  useEffect(() => {
    if (screen !== "chat" || !active) return;
    const phone = active.phone;
    const inst = active.instance || "";
    const beat = window.setInterval(async () => {
      const r = await callLock(phone, inst, "heartbeat");
      if (activePhoneRef.current === phone && r.ok) setLock({ held: Boolean(r.held), byName: r.lockedByName ?? null });
      void loadThread(phone, true);
    }, 12000);
    const release = () => {
      navigator.sendBeacon?.(
        "/api/whatsapp/lock",
        new Blob([JSON.stringify({ phone, instance: inst, action: "release" })], { type: "application/json" }),
      );
    };
    window.addEventListener("beforeunload", release);
    return () => {
      window.clearInterval(beat);
      window.removeEventListener("beforeunload", release);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, active?.phone]);

  async function send() {
    const text = composer.trim();
    if ((!text && !attachment) || !active || sending) return;
    if (lockedByOther) {
      setSendError(`المحادثة مفتوحة مع ${lock?.byName || "موظف آخر"}`);
      return;
    }
    setSending(true);
    setSendError("");
    const sent = attachment;
    const optimistic: ThreadMessage = {
      id: `tmp-${Date.now()}`,
      body: text || (sent ? `📎 ${sent.filename}` : ""),
      created_at: new Date().toISOString(),
      direction: "outbound",
      status: "sending",
    };
    setMessages((prev) => [...prev, optimistic]);
    setComposer("");
    setAttachment(null);
    requestAnimationFrame(() => threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: "smooth" }));

    try {
      const res = await fetch("/api/whatsapp/manual-send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: active.phone,
          message: text || undefined,
          mediaBase64: sent?.base64,
          mimeType: sent?.mimeType,
          filename: sent?.filename,
          agentId: me?.username,
          agentName: me?.displayName,
          customerName: active.customer_name || undefined,
          // Send back out on the SAME line the conversation is on. Support uses
          // its own pool; everyone else uses the conversation's brand (falling
          // back to the agent's default line).
          brand: me && scopeFor(me).isSupport ? SUPPORT_TEAM : active.line_brand || me?.brand || undefined,
          conversationInstance: active.instance || undefined,
        }),
      });
      const json = await res.json();
      if (res.status === 423) {
        setLock({ held: false, byName: json.lockedByName ?? null });
        setSendError(json.error || "المحادثة مفتوحة مع موظف آخر");
        setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
        setComposer(text);
      } else if (!res.ok || json.ok === false) {
        setSendError(json.error || "فشل الإرسال — تأكد إن الرقم متصل");
        setMessages((prev) => prev.map((m) => (m.id === optimistic.id ? { ...m, status: "failed" } : m)));
      } else {
        await loadThread(active.phone, true);
      }
    } catch {
      setSendError("خطأ في الإرسال");
      setMessages((prev) => prev.map((m) => (m.id === optimistic.id ? { ...m, status: "failed" } : m)));
    } finally {
      setSending(false);
    }
  }

  async function sendVoiceNote(base64: string, mime: string) {
    if (!active || sending) return;
    if (lockedByOther) {
      setSendError(`المحادثة مفتوحة مع ${lock?.byName || "موظف آخر"}`);
      return;
    }
    setSending(true);
    setSendError("");
    const optimistic: ThreadMessage = {
      id: `tmp-${Date.now()}`,
      body: "🎤 رسالة صوتية",
      created_at: new Date().toISOString(),
      direction: "outbound",
      status: "sending",
    };
    setMessages((prev) => [...prev, optimistic]);
    requestAnimationFrame(() => threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: "smooth" }));
    try {
      const res = await fetch("/api/whatsapp/manual-send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: active.phone,
          voiceNote: true,
          mediaBase64: base64,
          mimeType: mime,
          agentId: me?.username,
          agentName: me?.displayName,
          brand: me && scopeFor(me).isSupport ? SUPPORT_TEAM : active.line_brand || me?.brand || undefined,
          conversationInstance: active.instance || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || json.ok === false) {
        setSendError(json.error || "فشل إرسال الرسالة الصوتية");
        setMessages((prev) => prev.map((m) => (m.id === optimistic.id ? { ...m, status: "failed" } : m)));
      } else {
        await loadThread(active.phone, true);
      }
    } catch {
      setSendError("خطأ في إرسال الرسالة الصوتية");
      setMessages((prev) => prev.map((m) => (m.id === optimistic.id ? { ...m, status: "failed" } : m)));
    } finally {
      setSending(false);
    }
  }

  /* ------------------------------- rendering ------------------------------ */

  if (booting) {
    return (
      <div className="flex h-[100dvh] items-center justify-center bg-[#0b3d2e]">
        <Loader2 className="h-8 w-8 animate-spin text-white/80" />
      </div>
    );
  }

  if (!me) return <LoginScreen {...{ username, setUsername, password, setPassword, loginBusy, loginError, doLogin }} />;

  // Split individual chats from group chats (WhatsApp-style tabs). Search looks
  // across whichever tab is active.
  const inTab = conversations.filter((c) => (listTab === "groups" ? c.is_group : !c.is_group));
  const groupCount = conversations.filter((c) => c.is_group).length;
  const filtered = search.trim()
    ? inTab.filter(
        (c) =>
          c.phone.includes(search.replace(/\D/g, "")) ||
          (c.customer_name || "").toLowerCase().includes(search.trim().toLowerCase()),
      )
    : inTab;

  if (screen === "chat" && active) {
    return (
      <ChatScreen
        {...{ active, messages, loadingThread, composer, setComposer, attachment, setAttachment, sending, sendError,
          lock, lockedByOther, threadRef, fileRef, send, sendVoiceNote, closeChat }}
      />
    );
  }

  return (
    <ListScreen
      {...{ me, teamTitle: scopeFor(me).title, conversations: filtered, loadingList, search, setSearch,
        listTab, setListTab, groupCount, openChat, reload: loadList, doLogout }}
    />
  );
}

/* ============================== Login screen ============================== */

function LoginScreen(props: {
  username: string; setUsername: (v: string) => void;
  password: string; setPassword: (v: string) => void;
  loginBusy: boolean; loginError: string; doLogin: (e: React.FormEvent) => void;
}) {
  return (
    <div dir="rtl" className="flex min-h-[100dvh] flex-col items-center justify-center bg-gradient-to-b from-[#0b3d2e] to-[#08281f] px-6 text-white">
      <div className="mb-8 flex flex-col items-center gap-3">
        <div className="flex h-24 w-24 items-center justify-center rounded-3xl bg-white p-3 shadow-2xl">
          <Image src="/mega-trust-logo.png" alt="MegaTrust" width={80} height={80} className="object-contain" />
        </div>
        <h1 className="text-2xl font-black tracking-tight">ميجا تراست</h1>
        <p className="text-sm font-medium text-emerald-200/80">سجّل الدخول لمتابعة محادثاتك</p>
      </div>

      <form onSubmit={props.doLogin} className="w-full max-w-sm space-y-3">
        <input
          value={props.username}
          onChange={(e) => props.setUsername(e.target.value)}
          placeholder="اسم المستخدم"
          autoCapitalize="none"
          autoCorrect="off"
          dir="ltr"
          className="w-full rounded-2xl border border-white/15 bg-white/10 px-4 py-3.5 text-center text-sm font-bold text-white placeholder:text-white/50 outline-none focus:border-emerald-300"
        />
        <input
          value={props.password}
          onChange={(e) => props.setPassword(e.target.value)}
          type="password"
          placeholder="كلمة المرور"
          dir="ltr"
          className="w-full rounded-2xl border border-white/15 bg-white/10 px-4 py-3.5 text-center text-sm font-bold text-white placeholder:text-white/50 outline-none focus:border-emerald-300"
        />
        {props.loginError && (
          <p className="rounded-xl bg-rose-500/20 px-3 py-2 text-center text-xs font-bold text-rose-200">{props.loginError}</p>
        )}
        <button
          type="submit"
          disabled={props.loginBusy}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 px-4 py-3.5 text-sm font-black text-white shadow-lg transition active:scale-[0.98] disabled:opacity-60"
        >
          {props.loginBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          دخول
        </button>
      </form>

      <p className="mt-10 text-center text-[11px] font-semibold text-emerald-200/50">
        تطبيق خاص — ملك شركة ميجا تراست © {new Date().getFullYear()}
      </p>
    </div>
  );
}

/* =============================== List screen ============================== */

function ListScreen(props: {
  me: Me; teamTitle: string; conversations: Conversation[]; loadingList: boolean;
  search: string; setSearch: (v: string) => void;
  listTab: "chats" | "groups"; setListTab: (t: "chats" | "groups") => void; groupCount: number;
  openChat: (c: Conversation) => void; reload: () => void; doLogout: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div dir="rtl" className="flex h-[100dvh] flex-col bg-[#efeae2]">
      {/* Header */}
      <header className="flex items-center gap-3 bg-[#0b3d2e] px-4 pb-3 text-white" style={{ paddingTop: "calc(env(safe-area-inset-top) + 12px)" }}>
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white p-1">
          <Image src="/mega-trust-logo.png" alt="" width={28} height={28} className="object-contain" />
        </div>
        <div className="flex-1">
          <h1 className="text-base font-black leading-tight">ميجا تراست — {props.teamTitle}</h1>
          <p className="text-[11px] font-medium text-emerald-200/70">{props.me.displayName}</p>
        </div>
        <button onClick={props.reload} className="rounded-full p-2 active:bg-white/10" aria-label="تحديث">
          <RefreshCw className="h-5 w-5" />
        </button>
        <div className="relative">
          <button onClick={() => setMenuOpen((v) => !v)} className="rounded-full p-2 active:bg-white/10" aria-label="خروج">
            <LogOut className="h-5 w-5" />
          </button>
          {menuOpen && (
            <div className="absolute end-0 top-11 z-10 w-40 overflow-hidden rounded-xl bg-white text-slate-800 shadow-xl">
              <button onClick={props.doLogout} className="flex w-full items-center gap-2 px-4 py-3 text-sm font-bold text-rose-600 active:bg-rose-50">
                <LogOut className="h-4 w-4" />تسجيل الخروج
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Search */}
      <div className="bg-[#0b3d2e] px-3 pb-2">
        <div className="flex items-center gap-2 rounded-full bg-white/95 px-3 py-2">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            value={props.search}
            onChange={(e) => props.setSearch(e.target.value)}
            placeholder="بحث بالاسم أو الرقم"
            className="flex-1 bg-transparent text-sm font-semibold text-slate-700 outline-none"
          />
        </div>
      </div>

      {/* Chats / Groups tabs (like WhatsApp) */}
      <div className="flex bg-[#0b3d2e]">
        {(["chats", "groups"] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => props.setListTab(tab)}
            className={`flex-1 border-b-[3px] py-2.5 text-sm font-bold transition ${
              props.listTab === tab
                ? "border-emerald-300 text-white"
                : "border-transparent text-emerald-200/60"
            }`}
          >
            {tab === "chats" ? "المحادثات" : `الجروبات${props.groupCount ? ` (${props.groupCount})` : ""}`}
          </button>
        ))}
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto bg-white">
        {props.loadingList ? (
          <div className="flex h-40 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-emerald-700" /></div>
        ) : props.conversations.length === 0 ? (
          <div className="flex h-40 flex-col items-center justify-center gap-2 text-slate-400">
            <p className="text-sm font-bold">{props.listTab === "groups" ? "لا توجد جروبات" : "لا توجد محادثات"}</p>
          </div>
        ) : (
          props.conversations.map((c) => {
            const title = c.customer_name || c.phone;
            const busy = c.locked_by && c.locked_by.toLowerCase() !== props.me.username.toLowerCase();
            return (
              <button
                key={c.phone}
                onClick={() => props.openChat(c)}
                className="flex w-full items-center gap-3 border-b border-slate-100 px-3 py-3 text-start active:bg-slate-50"
              >
                <div
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-base font-black text-white"
                  style={{ background: c.is_group ? "#4a6572" : avatarColor(c.phone) }}
                >
                  {c.is_group ? <Users className="h-6 w-6" /> : title.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-[15px] font-bold text-slate-900" dir="ltr">{title}</p>
                    <span className="shrink-0 text-[11px] font-semibold text-slate-400">{timeLabel(c.last_message_at)}</span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <p className="min-w-0 flex-1 truncate text-[13px] font-medium text-slate-500">{c.last_message}</p>
                    {busy && <Lock className="h-3 w-3 shrink-0 text-amber-500" />}
                    {c.unread_count > 0 && (
                      <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-500 px-1.5 text-[11px] font-black text-white">
                        {c.unread_count}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>

      <footer className="bg-[#efeae2] py-2 text-center text-[10px] font-bold text-slate-400">
        ملك شركة ميجا تراست © {new Date().getFullYear()}
      </footer>
    </div>
  );
}

/* =============================== Chat screen ============================== */

function ChatScreen(props: {
  active: Conversation; messages: ThreadMessage[]; loadingThread: boolean;
  composer: string; setComposer: (v: string) => void;
  attachment: WhatsAppMediaAttachment | null; setAttachment: (a: WhatsAppMediaAttachment | null) => void;
  sending: boolean; sendError: string;
  lock: { held: boolean; byName: string | null } | null; lockedByOther: boolean;
  threadRef: React.RefObject<HTMLDivElement | null>; fileRef: React.RefObject<HTMLInputElement | null>;
  send: () => void; sendVoiceNote: (base64: string, mime: string) => Promise<void>; closeChat: () => void;
}) {
  const { active } = props;
  const title = active.customer_name || active.phone;
  return (
    <div dir="rtl" className="flex h-[100dvh] flex-col bg-[#efeae2]">
      {/* Header */}
      <header className="flex items-center gap-2 bg-[#0b3d2e] px-2 pb-2 text-white" style={{ paddingTop: "calc(env(safe-area-inset-top) + 8px)" }}>
        <button onClick={props.closeChat} className="rounded-full p-2 active:bg-white/10" aria-label="رجوع">
          <ArrowRight className="h-5 w-5" />
        </button>
        <div className="flex h-9 w-9 items-center justify-center rounded-full text-sm font-black text-white" style={{ background: avatarColor(active.phone) }}>
          {title.slice(0, 1).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold" dir="ltr">{title}</p>
          <p className="truncate text-[11px] font-medium text-emerald-200/70" dir="ltr">{active.phone}</p>
        </div>
      </header>

      {/* Thread */}
      <div
        ref={props.threadRef}
        className="flex-1 space-y-1.5 overflow-y-auto px-3 py-3"
        style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='40'%3E%3Cpath d='M0 39h40M39 0v40' stroke='%23d9d2c7' stroke-width='.5' opacity='.4'/%3E%3C/svg%3E\")" }}
      >
        {props.loadingThread && props.messages.length === 0 ? (
          <div className="flex h-full items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-emerald-700" /></div>
        ) : (
          props.messages.map((m) => {
            const out = String(m.direction || "").toLowerCase() !== "inbound";
            const hasMedia = Boolean(m.raw_payload?.media);
            const isPlaceholder = /^\[.+\]$/.test((m.body || "").trim());
            return (
              <div key={m.id} className={`flex ${out ? "justify-start" : "justify-end"}`}>
                <div className={`max-w-[82%] rounded-2xl px-2.5 py-1.5 shadow-sm ${out ? "rounded-tr-sm bg-[#d9fdd3]" : "rounded-tl-sm bg-white"}`}>
                  {m.raw_payload?.media_kind === "audio" && m.raw_payload?.media_data_url ? (
                    <audio controls src={m.raw_payload.media_data_url} className="h-9 max-w-[210px]" />
                  ) : hasMedia ? (
                    <WhatsAppMessageMedia
                      waMessageId={m.wa_message_id}
                      media={m.raw_payload!.media!}
                      caption={isPlaceholder ? undefined : m.body}
                      outbound={out}
                      isAr
                    />
                  ) : (
                    <p className="whitespace-pre-wrap break-words text-[14.5px] font-medium leading-6 text-slate-800">{m.body}</p>
                  )}
                  <p className={`mt-0.5 flex items-center justify-end gap-1 text-[10px] ${out ? "text-emerald-700/70" : "text-slate-400"}`}>
                    {timeLabel(m.created_at)}
                    {out && m.status === "sending" && <Loader2 className="h-2.5 w-2.5 animate-spin" />}
                    {out && m.status === "failed" && <span className="text-rose-500">✕</span>}
                    {/* sent = single ✓ · delivered = grey ✓✓ · read = blue ✓✓ */}
                    {out && m.status === "sent" && <Check className="h-3 w-3" />}
                    {out && m.status === "delivered" && <CheckCheck className="h-3 w-3" />}
                    {out && m.status === "read" && <CheckCheck className="h-3 w-3 text-sky-500" />}
                  </p>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Composer */}
      <div className="bg-[#efeae2] px-2 pb-[calc(env(safe-area-inset-bottom)+8px)] pt-2">
        {props.lockedByOther && (
          <p className="mb-1.5 flex items-center justify-center gap-1.5 rounded-full bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-800">
            <Lock className="h-3.5 w-3.5" />
            {props.lock?.byName || "موظف آخر"} بيرد على العميل دلوقتي — عرض فقط
          </p>
        )}
        {props.sendError && (
          <p className="mb-1.5 rounded-full bg-rose-100 px-3 py-1.5 text-center text-xs font-bold text-rose-700">{props.sendError}</p>
        )}
        {props.attachment && (
          <div className="mb-1.5 flex items-center gap-2 rounded-xl bg-white px-2.5 py-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100 text-[9px] font-black text-emerald-700">
              {props.attachment.mimeType.startsWith("image/") ? "IMG" : props.attachment.mimeType.startsWith("video/") ? "VID" : "FILE"}
            </div>
            <span className="min-w-0 flex-1 truncate text-xs font-bold text-slate-700">{props.attachment.filename}</span>
            <button onClick={() => props.setAttachment(null)} className="text-slate-400">✕</button>
          </div>
        )}
        <div className="flex items-end gap-1.5">
          <input
            ref={props.fileRef}
            type="file"
            accept="image/*,video/mp4,audio/*,application/pdf,.doc,.docx,.xls,.xlsx"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              try {
                props.setAttachment(await buildWhatsAppMediaAttachment(f));
              } catch {
                /* ignore unsupported */
              }
            }}
          />
          <div className="flex flex-1 items-end gap-1 rounded-3xl bg-white px-2 py-1">
            <button
              onClick={() => props.fileRef.current?.click()}
              disabled={props.lockedByOther}
              className="p-2 text-slate-400 disabled:opacity-30"
              aria-label="إرفاق"
            >
              <Paperclip className="h-5 w-5" />
            </button>
            <textarea
              value={props.composer}
              onChange={(e) => props.setComposer(e.target.value)}
              rows={1}
              disabled={props.lockedByOther}
              placeholder={props.lockedByOther ? "مقفولة — موظف آخر بيرد" : "اكتب رسالة"}
              className="max-h-28 flex-1 resize-none bg-transparent py-2 text-[15px] font-medium text-slate-800 outline-none disabled:cursor-not-allowed"
            />
            {/* Record + send a WhatsApp voice note (hidden while typing, like WhatsApp). */}
            {!props.lockedByOther && !props.composer.trim() && !props.attachment && (
              <VoiceRecorderButton onRecorded={props.sendVoiceNote} isAr />
            )}
          </div>
          <button
            onClick={props.send}
            disabled={props.sending || props.lockedByOther || (!props.composer.trim() && !props.attachment)}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white shadow-md transition active:scale-95 disabled:opacity-40"
            aria-label="إرسال"
          >
            {props.sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
          </button>
        </div>
      </div>
    </div>
  );
}
