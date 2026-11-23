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

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  ArrowRight,
  Bell,
  Check,
  CheckCheck,
  Contact,
  Loader2,
  Lock,
  LogOut,
  Eye,
  Paperclip,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  Users,
  Copy,
  Pencil,
  Forward,
  Zap,
  Mail,
  MailOpen,
  Plus as PlusIcon,
  X,
} from "lucide-react";
import { WhatsAppMessageMedia, type MessageMedia } from "@/components/whatsapp-message-media";
import {
  buildWhatsAppMediaAttachment,
  shrinkImageIfNeeded,
  validateWhatsAppMediaFile,
  whatsAppMediaLimit,
  formatBytes,
  type WhatsAppMediaAttachment,
} from "@/lib/whatsapp-media-utils";
import { ForwardDialog, type ForwardStatus } from "@/components/whatsapp-forward-dialog";
import { QUICK_REACTIONS, REACTION_LIBRARY } from "@/components/whatsapp-reaction-picker";
import { searchQuickReplies, type QuickReply } from "@/lib/support-quick-replies";
import { VoiceRecorderButton } from "@/components/VoiceRecorderButton";
import { InboundCallReceiver, sipExtensionForUsername } from "@/components/inbound-call-receiver";
import { normalizeSupportSaudiDial } from "@/lib/support-dial";
import { numberTag } from "@/lib/whatsapp-number-tags";

const SUPPORT_TEAM = "birdie_support";

/**
 * "الرقم الجديد" — which of our lines a conversation arrived on.
 *
 * Only the line brought over from respond.io carries a tag; every other number
 * renders exactly as before. It matters here because a thread is keyed by the
 * customer's phone alone, so the history of the old Birdie number and the new
 * one merge into a single conversation. Without the chip an agent reading that
 * thread cannot tell which number the customer is actually on.
 *
 * The web inbox has had this since the migration; the phone app had not, and
 * most of the sales team works from the phone.
 */
function LineChip({ instance }: { instance?: string | null }) {
  const tag = numberTag(instance);
  if (!tag) return null;
  return (
    <span
      title={tag.title}
      className="shrink-0 rounded-full bg-violet-100 px-1.5 py-[1px] text-[10px] font-bold text-violet-700"
    >
      {tag.label}
    </span>
  );
}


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
function scopeFor(me: Me): { title: string; team: string | null; isSupport: boolean; isManager: boolean; readOnly?: boolean } {
  const team = (me.team || "").toLowerCase();
  const isManager =
    me.role === "admin" ||
    me.role === "manager" ||
    me.agentRole === "manager" ||
    me.agentRole === "supervisor";
  // Read-only campaign monitor (e.g. Marketing following a campaign): sees the sales
  // Call Center + Moderation pool but cannot reply or edit anything.
  if (team === "campaign_monitor" || (me.agentRole || "").toLowerCase() === "monitor")
    return { title: "متابعة الحملة", team: "campaign_monitor", isSupport: false, isManager: false, readOnly: true };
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
  raw_payload?: {
    media?: MessageMedia;
    media_kind?: string;
    media_data_url?: string;
    /** The line the message is on (reactions go out on it). */
    instance?: string | null;
    /** The customer's reaction, and ours. */
    reaction?: string;
    agent_reaction?: string;
    agent_reaction_by?: string | null;
    /** Edited (by us or the customer), and the text it was first sent with. */
    edited_at?: string;
    original_body?: string;
    /** Who sent it from the system, and on which backend (Cloud lines cannot be edited). */
    sent_by?: string;
    provider?: "cloud" | "evolution";
    /** Sent from the system as a forward of another chat's message. */
    forwarded?: boolean;
  } | null;
};

/** A chat whose MESSAGES hold the searched word (the list's WhatsApp-style search). */
type MessageSearchHit = {
  phone: string;
  customer_name: string | null;
  instance?: string | null;
  snippet: string;
  direction: string | null;
  matched_at: string | null;
  count: number;
  message_id?: string;
};

/** WhatsApp lets the sender edit a message for 15 minutes. */
const EDIT_WINDOW_MS = 15 * 60 * 1000;

/** The searched word, marked inside a line. */
function highlightMatch(text: string, q: string) {
  const needle = q.trim();
  const at = needle ? text.toLowerCase().indexOf(needle.toLowerCase()) : -1;
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark className="rounded bg-amber-200/80 px-0.5 font-bold text-slate-900">{text.slice(at, at + needle.length)}</mark>
      {text.slice(at + needle.length)}
    </>
  );
}

/** A long press (or a right click): the phone's way to open a message's or a chat's menu. */
function useLongPress(onLong: () => void, ms = 450) {
  const timer = useRef<number | null>(null);
  const fired = useRef(false);
  const clear = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  return {
    fired,
    handlers: {
      onTouchStart: () => {
        fired.current = false;
        clear();
        timer.current = window.setTimeout(() => {
          fired.current = true;
          try {
            navigator.vibrate?.(15);
          } catch {
            /* no vibration */
          }
          onLong();
        }, ms);
      },
      onTouchEnd: clear,
      onTouchMove: clear,
      onTouchCancel: clear,
      onContextMenu: (e: React.MouseEvent) => {
        e.preventDefault();
        clear();
        fired.current = true;
        onLong();
      },
    },
  };
}

/**
 * Date formatters built once. toLocale*String with options builds a new
 * Intl.DateTimeFormat on every call, and the list and the thread call these for
 * every row on every render: most of the render time on a phone (2026-11-19).
 * Same options, same output.
 */
const FMT_TIME = new Intl.DateTimeFormat("ar-EG", { hour: "2-digit", minute: "2-digit" });
const FMT_DAY_MONTH = new Intl.DateTimeFormat("ar-EG", { day: "2-digit", month: "2-digit" });
const FMT_FULL_DATE = new Intl.DateTimeFormat("ar-EG", { day: "2-digit", month: "long", year: "numeric" });

function timeLabel(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return FMT_TIME.format(d);
  const yst = new Date(now);
  yst.setDate(now.getDate() - 1);
  if (d.toDateString() === yst.toDateString()) return "أمس";
  return FMT_DAY_MONTH.format(d);
}

/** Stable per-day key for grouping messages under date separators. */
function dayKey(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toDateString();
}

/** WhatsApp-style date chip: اليوم / أمس / full date. */
function dayLabel(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return "اليوم";
  const yst = new Date(now);
  yst.setDate(now.getDate() - 1);
  if (d.toDateString() === yst.toDateString()) return "أمس";
  return FMT_FULL_DATE.format(d);
}

/** Make URLs in a message (e.g. a shared location's Maps link) clickable. */
function linkify(text: string) {
  return String(text || "")
    .split(/(https?:\/\/[^\s]+)/g)
    .map((part, i) =>
      /^https?:\/\//.test(part) ? (
        <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="font-bold text-sky-600 underline break-all">
          {part}
        </a>
      ) : (
        <span key={i}>{part}</span>
      ),
    );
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
  // Notification permission state, so we can show an "enable" prompt (Android
  // Chrome only shows the permission dialog on a user tap, not on load).
  const [notifState, setNotifState] = useState<"default" | "granted" | "denied" | "unsupported">("default");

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

  // 2026-11-22: the desktop inbox's WhatsApp features, on the phone.
  // Editing one of our own messages: the composer holds its text until saved.
  const [editing, setEditing] = useState<ThreadMessage | null>(null);
  // The message whose menu is open (long press): reactions, copy, edit, forward.
  const [sheetMsg, setSheetMsg] = useState<ThreadMessage | null>(null);
  // The message being forwarded to other chats of the same line.
  const [forwardMsg, setForwardMsg] = useState<ThreadMessage | null>(null);
  // Technical Support: the chat whose menu is open in the list (mark read / unread).
  const [rowSheet, setRowSheet] = useState<Conversation | null>(null);
  // The list search also finds a word inside the messages.
  const [wordHits, setWordHits] = useState<MessageSearchHit[] | null>(null);
  const [wordSearching, setWordSearching] = useState(false);
  // Open a chat on the message a search hit points at, and flash it.
  const [pendingJump, setPendingJump] = useState<{ phone: string; q: string; messageId?: string } | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  // "Edit" is offered for 15 minutes; this keeps that honest on screen.
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Register the service worker so the app is installable / launchable as a PWA.
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/m" }).catch(() => null);
    }
  }, []);

  // Reflect the current permission, and if it's ALREADY granted just (re)subscribe
  // silently. If it's "default" we can't prompt without a tap — the banner does that.
  useEffect(() => {
    if (!me) return;
    if (typeof Notification === "undefined") {
      setNotifState("unsupported");
      return;
    }
    setNotifState(Notification.permission as "default" | "granted" | "denied");
    if (Notification.permission === "granted") void subscribeToPush();
  }, [me]);

  // Triggered by the "enable notifications" button (a real user gesture).
  async function enableNotifications() {
    await subscribeToPush();
    if (typeof Notification !== "undefined") {
      setNotifState(Notification.permission as "default" | "granted" | "denied");
    }
  }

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
      // Transient network blip or a server restart (our deploys) — do NOT kick the
      // agent to the login screen. Keep whatever session we already had; the next
      // check recovers. Only an explicit authenticated:false above logs them out.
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

  // List-load bookkeeping (2026-11-19): a POLL never starts while another list
  // request is still running, and an answer identical to the last one, applied to
  // a list nobody has touched since, keeps the same array so the list does not
  // re-render for nothing.
  const listInFlightRef = useRef(0);
  const lastListRef = useRef<{ text: string; applied: Conversation[] | null }>({ text: "", applied: null });

  const loadList = useCallback(async (opts?: { poll?: boolean }) => {
    if (!me) return;
    if (opts?.poll && listInFlightRef.current > 0) return;
    const scope = scopeFor(me);
    const params = new URLSearchParams({ all: "1", limit: "500" });
    if (scope.team) params.set("team", scope.team);
    listInFlightRef.current += 1;
    // A list request that never answers (a stalled mobile connection) must not
    // hold back the polls behind it: it is given up after 30 s.
    const controller = new AbortController();
    const abortTimer = window.setTimeout(() => controller.abort(), 30_000);
    try {
      // The API is authoritative: it downgrades all=1 to own-conversations for a
      // non-manager, gates the support line, and excludes support for everyone else.
      const res = await fetch(`/api/whatsapp/inbox?${params.toString()}`, { cache: "no-store", signal: controller.signal });
      const text = await res.text();
      const unchanged = text === lastListRef.current.text;
      const json = JSON.parse(text);
      if (json.ok) {
        const fresh: Conversation[] = json.conversations || [];
        setConversations((prev) => {
          if (unchanged && prev === lastListRef.current.applied) return prev;
          lastListRef.current.applied = fresh;
          return fresh;
        });
        lastListRef.current.text = text;
      }
    } catch {
      /* ignore */
    } finally {
      window.clearTimeout(abortTimer);
      listInFlightRef.current = Math.max(0, listInFlightRef.current - 1);
      setLoadingList(false);
    }
  }, [me]);

  useEffect(() => {
    if (!me) return;
    void loadList();
    // Paused while the app is in the background or the screen is off, and caught
    // up the moment it is shown again (2026-11-19).
    const id = window.setInterval(() => {
      if (document.hidden) return;
      if (activePhoneRef.current === null) void loadList({ poll: true });
    }, 12000);
    const onVisibility = () => {
      if (!document.hidden && activePhoneRef.current === null) void loadList({ poll: true });
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibility);
    };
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

  // The last thread answer applied: a background refresh that brings nothing new
  // keeps the same messages array, does not re-render, and does not yank the view
  // back to the bottom while the agent is reading higher up.
  const lastThreadRef = useRef<{ phone: string; text: string; applied: ThreadMessage[] | null }>({
    phone: "",
    text: "",
    applied: null,
  });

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
      const text = await res.text();
      const same = background && lastThreadRef.current.phone === phone && lastThreadRef.current.text === text;
      const json = JSON.parse(text);
      if (json.ok && activePhoneRef.current === phone) {
        setMessages((prev) => {
          if (same && prev === lastThreadRef.current.applied) return prev;
          const next: ThreadMessage[] = json.messages || [];
          lastThreadRef.current.applied = next;
          return next;
        });
        lastThreadRef.current.phone = phone;
        lastThreadRef.current.text = text;
        if (!same) requestAnimationFrame(() => threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight }));
      }
    } catch {
      /* ignore */
    } finally {
      if (!background) setLoadingThread(false);
    }
  }, []);

  function openChat(c: Conversation) {
    // A freshly opened chat always takes its first answer as new (and scrolls
    // to the newest message), even if it is the same text as the last visit.
    lastThreadRef.current = { phone: "", text: "", applied: null };
    setActive(c);
    activePhoneRef.current = c.phone;
    setScreen("chat");
    setMessages([]);
    setComposer("");
    setAttachment(null);
    setSendError("");
    setLock(null);
    setEditing(null);
    setSheetMsg(null);
    setForwardMsg(null);
    setConversations((prev) => prev.map((x) => (x.phone === c.phone ? { ...x, unread_count: 0 } : x)));
    // Mark "seen": clears the unread badge everywhere (app + desktop stay in sync)
    // and sends the blue ✓✓ read receipt to the customer — like WhatsApp + Web.
    void fetch("/api/whatsapp/mark-read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        phone: c.phone,
        brand: me && scopeFor(me).isSupport ? SUPPORT_TEAM : c.line_brand || me?.brand || undefined,
      }),
    }).catch(() => null);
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
      // Same holder as before: keep the same object, so the whole thread is not
      // re-rendered every 12 s for nothing.
      if (activePhoneRef.current === phone && r.ok) {
        const held = Boolean(r.held), byName = r.lockedByName ?? null;
        setLock((prev) => (prev && prev.held === held && prev.byName === byName ? prev : { held, byName }));
      }
      // The heartbeat keeps this chat the agent's even in the background; the
      // thread itself is only re-read while it can be seen (2026-11-19).
      if (!document.hidden) void loadThread(phone, true);
    }, 12000);
    const onVisibility = () => {
      if (!document.hidden && activePhoneRef.current === phone) void loadThread(phone, true);
    };
    document.addEventListener("visibilitychange", onVisibility);
    const release = () => {
      navigator.sendBeacon?.(
        "/api/whatsapp/lock",
        new Blob([JSON.stringify({ phone, instance: inst, action: "release" })], { type: "application/json" }),
      );
    };
    window.addEventListener("beforeunload", release);
    return () => {
      window.clearInterval(beat);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("beforeunload", release);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, active?.phone]);

  async function send() {
    if (editing) {
      await saveEdit();
      return;
    }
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

  /* --------------------- message actions (2026-11-22) --------------------- */

  const isSupportUser = Boolean(me && scopeFor(me).isSupport);
  const readOnlyUser = Boolean(me && scopeFor(me).readOnly);

  /** Our own text message, sent from the system by this agent, on an Evolution line, under 15 minutes old. */
  function canEditMessage(m: ThreadMessage): boolean {
    if (readOnlyUser || !me || lockedByOther) return false;
    if (String(m.direction || "").toLowerCase() === "inbound") return false;
    if (!m.wa_message_id || m.status === "failed" || m.status === "sending") return false;
    const rp = m.raw_payload || {};
    if (rp.media || rp.media_kind) return false;
    if (rp.provider !== "evolution") return false;
    if (String(rp.sent_by || "").toLowerCase() !== me.username.toLowerCase()) return false;
    return nowTick - new Date(m.created_at).getTime() < EDIT_WINDOW_MS;
  }

  function canReactTo(m: ThreadMessage): boolean {
    if (readOnlyUser || !me || lockedByOther) return false;
    return Boolean(m.wa_message_id && m.raw_payload?.instance && m.status !== "failed" && m.status !== "sending");
  }

  function canForward(m: ThreadMessage): boolean {
    if (readOnlyUser || !me || m.id.startsWith("tmp-") || m.status === "failed" || m.status === "sending") return false;
    const rp = m.raw_payload || {};
    if (rp.media || (rp.media_kind === "audio" && rp.media_data_url)) return true;
    const body = (m.body || "").trim();
    return Boolean(body) && body !== "(no text)" && !/^\[.+\]$/.test(body);
  }

  function startEdit(m: ThreadMessage) {
    setSheetMsg(null);
    setAttachment(null);
    setSendError("");
    setEditing(m);
    setComposer(m.body || "");
  }

  function cancelEdit() {
    setEditing(null);
    setComposer("");
  }

  async function saveEdit() {
    const target = editing;
    const text = composer.trim();
    if (!target || !text || !active) return;
    if (text === (target.body || "").trim()) {
      cancelEdit();
      return;
    }
    if (Date.now() - new Date(target.created_at).getTime() >= EDIT_WINDOW_MS) {
      setSendError("عدّت 15 دقيقة على الرسالة — واتساب مبيسمحش بتعديلها");
      return;
    }
    setSending(true);
    setSendError("");
    const before = target;
    setMessages((prev) =>
      prev.map((m) =>
        m.id === target.id
          ? { ...m, body: text, raw_payload: { ...(m.raw_payload || {}), edited_at: new Date().toISOString(), original_body: m.raw_payload?.original_body ?? m.body } }
          : m,
      ),
    );
    setEditing(null);
    setComposer("");
    try {
      const res = await fetch("/api/whatsapp/message/edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: target.id, text }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.ok === false) {
        setMessages((prev) => prev.map((m) => (m.id === before.id ? before : m)));
        setSendError(json?.error || "تعذّر تعديل الرسالة");
      }
    } catch {
      setMessages((prev) => prev.map((m) => (m.id === before.id ? before : m)));
      setSendError("تعذّر تعديل الرسالة");
    } finally {
      setSending(false);
    }
  }

  /** Send a reaction; the one we already put there takes it back (WhatsApp's toggle). */
  async function sendReaction(m: ThreadMessage, emoji: string) {
    setSheetMsg(null);
    const previous = m.raw_payload?.agent_reaction || "";
    const next = previous === emoji ? "" : emoji;
    const paint = (value: string) =>
      setMessages((prev) =>
        prev.map((x) => {
          if (x.id !== m.id) return x;
          const rp = { ...(x.raw_payload || {}) };
          if (value) rp.agent_reaction = value;
          else delete rp.agent_reaction;
          return { ...x, raw_payload: rp };
        }),
      );
    paint(next);
    try {
      const res = await fetch("/api/whatsapp/message/react", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: m.id, emoji: next }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.ok === false) {
        paint(previous);
        setSendError(json?.error || "تعذّر إرسال الريأكشن");
      }
    } catch {
      paint(previous);
      setSendError("تعذّر إرسال الريأكشن");
    }
  }

  async function copyMessage(m: ThreadMessage) {
    setSheetMsg(null);
    const text = (m.body || "").trim();
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
      else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
    } catch {
      setSendError("تعذّر النسخ");
    }
  }

  /** Check, shrink and stage one file (from the paperclip or a paste). */
  async function attachFile(file: File) {
    try {
      const prepared = await shrinkImageIfNeeded(file);
      const check = validateWhatsAppMediaFile(prepared);
      if (!check.ok) {
        setSendError(
          check.error === "unsupported_type"
            ? "نوع الملف ده مش مدعوم على واتساب"
            : `الملف حجمه ${formatBytes(prepared.size)} وواتساب أقصى حد عنده ${formatBytes(whatsAppMediaLimit(prepared.type))}`,
        );
        return;
      }
      setAttachment(await buildWhatsAppMediaAttachment(prepared));
      setSendError("");
    } catch {
      setSendError("تعذّر تجهيز الملف");
    }
  }

  /** A photo or video pasted into the composer (the keyboard's clipboard). Text on the clipboard wins. */
  function onComposerPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const data = e.clipboardData;
    const files = Array.from(data?.files || []).length
      ? Array.from(data.files)
      : Array.from(data?.items || []).filter((i) => i.kind === "file").map((i) => i.getAsFile()).filter((f): f is File => Boolean(f));
    if (!files.length || (data.getData("text/plain") || "").trim()) return;
    e.preventDefault();
    if (editing || lockedByOther) return;
    void attachFile(files[0]);
  }

  /** The other customers of the same line, newest first. */
  const forwardLine = (forwardMsg ? (active?.instance || forwardMsg.raw_payload?.instance || "") : "").toLowerCase();
  const forwardCandidates = forwardMsg
    ? conversations.filter((c, i, all) => {
        if (c.is_group || c.phone === active?.phone || all.findIndex((x) => x.phone === c.phone) !== i) return false;
        return !forwardLine || String(c.instance || "").toLowerCase() === forwardLine;
      })
    : [];

  function blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || "").split(",")[1] || "");
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  /** Re-send the message to each chosen chat through manual-send (every rule of a normal send applies). */
  async function forwardMessage(m: ThreadMessage, phones: string[], report: (phone: string, s: ForwardStatus) => void): Promise<string | null> {
    if (!me) return "سجّل دخول الأول";
    const rp = m.raw_payload || {};
    const body = (m.body || "").trim();
    const caption = body && !/^\[.+\]$/.test(body) && body !== "(no text)" ? body : undefined;
    let payload: Record<string, unknown>;
    try {
      if (rp.media_kind === "audio" && rp.media_data_url) {
        const [head, data] = String(rp.media_data_url).split(",");
        payload = { mediaBase64: data, mimeType: head.replace(/^data:/, "").replace(/;base64$/, "") || "audio/ogg", voiceNote: true };
      } else if (rp.media && m.wa_message_id) {
        const res = await fetch(`/api/whatsapp/media/${encodeURIComponent(m.wa_message_id)}`);
        if (!res.ok) return "الملف ده مبقاش متاح، فمينفعش يتحول";
        const blob = await res.blob();
        const mime = String(rp.media.mimetype || blob.type || "application/octet-stream").split(";")[0].trim();
        if (blob.size > whatsAppMediaLimit(mime)) return `الملف حجمه ${formatBytes(blob.size)} وواتساب أقصى حد عنده ${formatBytes(whatsAppMediaLimit(mime))}`;
        const base64 = await blobToBase64(blob);
        const isVoice = String(rp.media.kind || "").toLowerCase() === "audio" && mime.includes("ogg");
        const ext = (mime.split("/")[1] || "bin").replace("jpeg", "jpg").replace("quicktime", "mov");
        payload = isVoice
          ? { mediaBase64: base64, mimeType: mime, voiceNote: true }
          : { mediaBase64: base64, mimeType: mime, filename: rp.media.filename || `file.${ext}`, message: caption };
      } else if (caption) {
        payload = { message: caption };
      } else {
        return "مفيش حاجة في الرسالة دي تتحول";
      }
    } catch {
      return "تعذّر تجهيز الرسالة للتحويل";
    }
    for (const phone of phones) {
      const target = conversations.find((c) => c.phone === phone);
      report(phone, { state: "sending" });
      try {
        const res = await fetch("/api/whatsapp/manual-send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            phone,
            ...payload,
            agentId: me.username,
            agentName: me.displayName,
            customerName: target?.customer_name || undefined,
            brand: isSupportUser ? SUPPORT_TEAM : target?.line_brand || me.brand || undefined,
            conversationInstance: target?.instance || undefined,
            forwarded: true,
          }),
        });
        const json = await res.json().catch(() => null);
        report(phone, res.ok && json?.ok !== false ? { state: "ok" } : { state: "error", error: json?.error || "موصلتش" });
      } catch {
        report(phone, { state: "error", error: "خطأ في الاتصال" });
      }
    }
    void loadList();
    return null;
  }

  /** Technical Support: back to unread (in the system only), or read without opening. */
  async function markUnread(phone: string) {
    setRowSheet(null);
    setConversations((prev) => prev.map((c) => (c.phone === phone ? { ...c, unread_count: Math.max(1, Number(c.unread_count) || 0) } : c)));
    try {
      const res = await fetch("/api/whatsapp/conversations/unread", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.ok === false) setSendError(json?.error || "تعذّر تعليم المحادثة كغير مقروءة");
    } catch {
      setSendError("تعذّر تعليم المحادثة كغير مقروءة");
    }
  }

  async function markRead(phone: string) {
    setRowSheet(null);
    setConversations((prev) => prev.map((c) => (c.phone === phone ? { ...c, unread_count: 0 } : c)));
    await fetch("/api/whatsapp/conversations/read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone }),
    }).catch(() => null);
  }

  /** From an open chat: mark it unread and go back to the list (an open chat would read it again). */
  async function leaveAsUnread() {
    const phone = activePhoneRef.current;
    if (!phone) return;
    await markUnread(phone);
    closeChat();
  }

  // The list's word search: what is typed is also looked up inside the messages, once typing pauses.
  useEffect(() => {
    const q = search.trim();
    if (!me || readOnlyUser || q.length < 2) {
      setWordHits(null);
      setWordSearching(false);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      setWordSearching(true);
      const scopeQ = isSupportUser ? `&scope=${SUPPORT_TEAM}` : "";
      fetch(`/api/whatsapp/history/search?q=${encodeURIComponent(q)}${scopeQ}`, { cache: "no-store" })
        .then((r) => r.json())
        .then((j) => {
          if (alive) setWordHits(j?.ok ? (j.results as MessageSearchHit[]) : []);
        })
        .catch(() => {
          if (alive) setWordHits([]);
        })
        .finally(() => {
          if (alive) setWordSearching(false);
        });
    }, 500);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [search, me, readOnlyUser, isSupportUser]);

  function openWordHit(h: MessageSearchHit) {
    const known = conversations.find((c) => c.phone === h.phone);
    openChat(
      known || {
        phone: h.phone,
        customer_name: h.customer_name,
        last_message: h.snippet,
        last_message_at: h.matched_at,
        unread_count: 0,
        instance: h.instance ?? null,
        line_brand: null,
        is_group: false,
        locked_by: null,
        locked_by_name: null,
      },
    );
    setPendingJump({ phone: h.phone, q: search, messageId: h.message_id });
  }

  // A chat opened from a search hit lands on the matching message and flashes it.
  useEffect(() => {
    if (!pendingJump || !active || pendingJump.phone !== active.phone || messages.length === 0) return;
    const q = pendingJump.q.trim().toLowerCase();
    const target =
      (pendingJump.messageId ? messages.find((m) => m.id === pendingJump.messageId) : undefined) ||
      [...messages].reverse().find((m) => q && (m.body || "").toLowerCase().includes(q));
    setPendingJump(null);
    if (!target) return;
    window.setTimeout(() => {
      document.getElementById(`m-msg-${target.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      setFlashId(target.id);
      window.setTimeout(() => setFlashId((cur) => (cur === target.id ? null : cur)), 2400);
    }, 150);
  }, [pendingJump, active, messages]);

  /* ------------------------------ new chat ------------------------------ */

  // Start a chat with a number that isn't in the list yet (or open it if it is).
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [contactsSupported, setContactsSupported] = useState(false);
  useEffect(() => {
    setContactsSupported(
      typeof navigator !== "undefined" &&
        "contacts" in navigator &&
        typeof (navigator as unknown as { contacts?: { select?: unknown } }).contacts?.select === "function",
    );
  }, []);

  function startChatWith(rawPhone: string, name?: string) {
    const phone = String(rawPhone || "").replace(/\D/g, "");
    if (phone.length < 8) return;
    setNewChatOpen(false);
    const existing = conversations.find((c) => c.phone.replace(/\D/g, "") === phone);
    if (existing) {
      openChat(existing);
      return;
    }
    openChat({
      phone,
      customer_name: name?.trim() || null,
      last_message: "",
      last_message_at: new Date().toISOString(),
      unread_count: 0,
      instance: null,
      line_brand: me?.brand || null,
      is_group: false,
      locked_by: null,
      locked_by_name: null,
    });
  }

  // Pull selected contacts (name + number) from the device — Contact Picker API.
  // The web can only read what the user PICKS, never the whole address book.
  async function pickContacts(): Promise<{ name: string; tel: string }[]> {
    try {
      const c = (
        navigator as unknown as {
          contacts?: {
            select?: (props: string[], opts: { multiple: boolean }) => Promise<Array<{ name?: string[]; tel?: string[] }>>;
          };
        }
      ).contacts;
      if (!c?.select) return [];
      const selected = await c.select(["name", "tel"], { multiple: true });
      return selected
        .map((s) => ({ name: (s.name?.[0] || "").trim(), tel: (s.tel?.[0] || "").replace(/[^\d+]/g, "") }))
        .filter((x) => x.tel);
    } catch {
      return [];
    }
  }

  /* ------------------------------- calling ------------------------------ */

  // Feed the SIP engine (InboundCallReceiver) the signed-in agent, so it
  // registers THIS user's call-center extension for making/receiving calls.
  useEffect(() => {
    if (!me) return;
    try {
      localStorage.setItem("ops_matrix_username", me.username.toLowerCase());
      if (me.brand) localStorage.setItem("ops_matrix_brand", me.brand);
    } catch {
      /* ignore */
    }
  }, [me]);

  // Only offer the Call button once the agent's extension is actually registered.
  const [canCall, setCanCall] = useState(false);
  useEffect(() => {
    const onStatus = (e: Event) => {
      const d = (e as CustomEvent<{ registered?: boolean }>).detail;
      setCanCall(Boolean(d?.registered));
    };
    window.addEventListener("ops:sip-registration-status", onStatus);
    return () => window.removeEventListener("ops:sip-registration-status", onStatus);
  }, []);

  function callCustomer(phone: string, name?: string | null) {
    let ext = String(phone || "").replace(/\D/g, "");
    if (!ext) return;
    // Conversations store Egyptian numbers international ("20…"), which the dialer
    // forwards as-is (no outbound route) so the PBX drops the call. The PBX routes
    // Egyptian calls as "8" + the local number, so swap the leading country-code
    // "2" for the "8" prefix right here — the site's main dial settings stay as they
    // are (this affects the app only), so nothing else is disrupted.
    if (ext.startsWith("20")) {
      ext = `8${ext.slice(1)}`; // Egypt: 20XXXXXXXXXX -> 80XXXXXXXXXX
    } else if (ext.startsWith("966") || ext.startsWith("05")) {
      // KSA technical support: the gateway wants 00 + subscriber, so drop the
      // 966 country code (or the local trunk 0) and prefix 00.
      ext = normalizeSupportSaudiDial(ext); // 966XXXXXXXXX / 05XXXXXXXX -> 00XXXXXXXXX
    }
    window.dispatchEvent(new CustomEvent("ops:sip-outbound-call", { detail: { ext, name: name || ext } }));
  }

  /* ------------------------------- rendering ------------------------------ */

  if (booting) {
    return (
      <div className="flex h-[100dvh] items-center justify-center bg-[#0f2c52]">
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

  const screenEl = newChatOpen ? (
    <NewChatScreen
      {...{ contactsSupported, conversations, pickContacts, startChatWith, onClose: () => setNewChatOpen(false) }}
    />
  ) : screen === "chat" && active ? (
    <ChatScreen
      {...{ active, messages, loadingThread, composer, setComposer, attachment, setAttachment, sending, sendError,
        lock, lockedByOther, threadRef, fileRef, send, sendVoiceNote, closeChat, canCall,
        readOnly: Boolean(scopeFor(me).readOnly),
        onCall: () => callCustomer(active.phone, active.customer_name),
        meUsername: me.username, isSupport: scopeFor(me).isSupport, editing, cancelEdit, nowTick, flashId,
        openSheet: (m: ThreadMessage) => setSheetMsg(m), attachFile, onComposerPaste,
        onLeaveUnread: () => void leaveAsUnread() }}
    />
  ) : (
    <ListScreen
      {...{ me, teamTitle: scopeFor(me).title, conversations: filtered, loadingList, search, setSearch,
        listTab, setListTab, groupCount, notifState, enableNotifications, openChat, reload: loadList, doLogout,
        onNewChat: () => setNewChatOpen(true),
        wordHits, wordSearching, openWordHit,
        onRowMenu: scopeFor(me).isSupport && !scopeFor(me).readOnly ? (c: Conversation) => setRowSheet(c) : undefined }}
    />
  );

  return (
    <>
      {/* SIP engine — registers this agent's extension and handles inbound +
          outbound call-center calls. Kept mounted across every screen so a call
          survives navigation. Only for users who actually have a call extension. */}
      {sipExtensionForUsername(me.username) && (
        <InboundCallReceiver showPanel incomingEnabled inboundModalVariant="dark" />
      )}
      {screenEl}

      {/* A message's menu (long press): reactions, copy, edit, forward. */}
      {sheetMsg && (
        <MessageSheet
          message={sheetMsg}
          canReact={canReactTo(sheetMsg)}
          canEdit={canEditMessage(sheetMsg)}
          canForward={canForward(sheetMsg)}
          editMinutesLeft={Math.max(0, Math.ceil((EDIT_WINDOW_MS - (nowTick - new Date(sheetMsg.created_at).getTime())) / 60000))}
          onReact={(e) => void sendReaction(sheetMsg, e)}
          onCopy={() => void copyMessage(sheetMsg)}
          onEdit={() => startEdit(sheetMsg)}
          onForward={() => {
            setForwardMsg(sheetMsg);
            setSheetMsg(null);
          }}
          onClose={() => setSheetMsg(null)}
        />
      )}

      {forwardMsg && (
        <ForwardDialog
          preview={(() => {
            const rp = forwardMsg.raw_payload || {};
            const kind = String(rp.media?.kind || (rp.media_kind === "audio" ? "audio" : "")).toLowerCase();
            const label = kind === "image" || kind === "sticker" ? "📷 صورة" : kind === "video" ? "🎬 فيديو" : kind === "audio" ? "🎤 رسالة صوتية" : kind ? `📄 ${rp.media?.filename || "ملف"}` : "";
            const caption = /^\[.+\]$/.test((forwardMsg.body || "").trim()) ? "" : (forwardMsg.body || "").trim();
            return [label, caption].filter(Boolean).join(" — ") || "رسالة";
          })()}
          lineLabel={forwardLine ? (forwardLine === "birdie_support_2" ? "خط الدعم الفني" : numberTag(forwardLine)?.label || forwardLine) : null}
          candidates={forwardCandidates}
          isAr
          onForward={(phones, report) => forwardMessage(forwardMsg, phones, report)}
          onClose={() => setForwardMsg(null)}
        />
      )}

      {/* Technical Support: a chat's menu in the list (long press). */}
      {rowSheet && (
        <div className="fixed inset-0 z-[90] flex items-end bg-slate-900/40" onClick={() => setRowSheet(null)}>
          <div dir="rtl" className="w-full rounded-t-3xl bg-white pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3" onClick={(e) => e.stopPropagation()}>
            <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-slate-300" />
            <p className="truncate px-5 pb-2 text-sm font-black text-slate-900" dir="auto">{rowSheet.customer_name || rowSheet.phone}</p>
            <button
              onClick={() => void (Number(rowSheet.unread_count) > 0 ? markRead(rowSheet.phone) : markUnread(rowSheet.phone))}
              className="flex w-full items-center gap-3 px-5 py-3.5 text-start text-[15px] font-bold text-slate-800 active:bg-slate-50"
            >
              {Number(rowSheet.unread_count) > 0 ? <MailOpen className="h-5 w-5 text-[#0f2c52]" /> : <Mail className="h-5 w-5 text-[#0f2c52]" />}
              {Number(rowSheet.unread_count) > 0 ? "تعليم كمقروءة" : "تعليم كغير مقروءة"}
            </button>
            <button onClick={() => setRowSheet(null)} className="w-full px-5 py-3 text-center text-sm font-bold text-slate-500 active:bg-slate-50">
              إلغاء
            </button>
          </div>
        </div>
      )}
    </>
  );
}

/* ============================ Message menu sheet =========================== */

function MessageSheet(props: {
  message: ThreadMessage;
  canReact: boolean;
  canEdit: boolean;
  canForward: boolean;
  editMinutesLeft: number;
  onReact: (emoji: string) => void;
  onCopy: () => void;
  onEdit: () => void;
  onForward: () => void;
  onClose: () => void;
}) {
  const [full, setFull] = useState(false);
  const [tab, setTab] = useState(REACTION_LIBRARY[0].key);
  const current = props.message.raw_payload?.agent_reaction || "";
  const hasText = Boolean((props.message.body || "").trim()) && !/^\[.+\]$/.test((props.message.body || "").trim());
  const group = REACTION_LIBRARY.find((g) => g.key === tab) || REACTION_LIBRARY[0];
  const emojiBtn = (e: string, big: boolean) => (
    <button
      key={e}
      onClick={() => props.onReact(e)}
      className={`flex items-center justify-center rounded-full leading-none transition active:scale-125 ${big ? "h-11 w-11 text-[26px]" : "h-10 w-10 text-[24px]"} ${e === current ? "bg-blue-100 ring-2 ring-[#0f2c52]/40" : ""}`}
    >
      {e}
    </button>
  );
  return (
    <div className="fixed inset-0 z-[90] flex items-end bg-slate-900/40" onClick={props.onClose}>
      <div dir="rtl" className="w-full rounded-t-3xl bg-white pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300" />
        {props.canReact && (
          <div className="px-3">
            <div className="flex items-center justify-between gap-1 rounded-full bg-slate-100 px-2 py-1" dir="ltr">
              {QUICK_REACTIONS.map((e) => emojiBtn(e, true))}
              <button onClick={() => setFull((v) => !v)} aria-label="كل الإيموجي" className={`flex h-11 w-11 items-center justify-center rounded-full text-slate-500 ${full ? "bg-white" : ""}`}>
                <PlusIcon className="h-5 w-5" />
              </button>
            </div>
            {full && (
              <div className="mt-2">
                <div className="mb-1 flex gap-1" dir="ltr">
                  {REACTION_LIBRARY.map((g) => (
                    <button key={g.key} onClick={() => setTab(g.key)} className={`flex h-9 flex-1 items-center justify-center rounded-lg text-lg ${tab === g.key ? "bg-blue-100" : "bg-slate-50"}`}>
                      {g.icon}
                    </button>
                  ))}
                </div>
                <div className="grid max-h-52 grid-cols-8 gap-0.5 overflow-y-auto" dir="ltr">
                  {group.emojis.map((e) => emojiBtn(e, false))}
                </div>
              </div>
            )}
          </div>
        )}
        <div className="mt-2">
          {hasText && (
            <button onClick={props.onCopy} className="flex w-full items-center gap-3 px-5 py-3.5 text-start text-[15px] font-bold text-slate-800 active:bg-slate-50">
              <Copy className="h-5 w-5 text-[#0f2c52]" />نسخ
            </button>
          )}
          {props.canEdit && (
            <button onClick={props.onEdit} className="flex w-full items-center gap-3 px-5 py-3.5 text-start text-[15px] font-bold text-slate-800 active:bg-slate-50">
              <Pencil className="h-5 w-5 text-[#0f2c52]" />تعديل
              <span className="ms-auto text-[11px] font-semibold text-slate-400">فاضل {props.editMinutesLeft} دقيقة</span>
            </button>
          )}
          {props.canForward && (
            <button onClick={props.onForward} className="flex w-full items-center gap-3 px-5 py-3.5 text-start text-[15px] font-bold text-slate-800 active:bg-slate-50">
              <Forward className="h-5 w-5 text-[#0f2c52]" />تحويل
            </button>
          )}
          <button onClick={props.onClose} className="w-full px-5 py-3 text-center text-sm font-bold text-slate-500 active:bg-slate-50">
            إلغاء
          </button>
        </div>
      </div>
    </div>
  );
}

/* ============================== Login screen ============================== */

function LoginScreen(props: {
  username: string; setUsername: (v: string) => void;
  password: string; setPassword: (v: string) => void;
  loginBusy: boolean; loginError: string; doLogin: (e: React.FormEvent) => void;
}) {
  return (
    <div dir="rtl" className="flex min-h-[100dvh] flex-col items-center justify-center bg-gradient-to-b from-[#0f2c52] to-[#0a1f3c] px-6 text-white">
      <div className="mb-8 flex flex-col items-center gap-3">
        <div className="flex h-24 w-24 items-center justify-center rounded-3xl bg-white p-3 shadow-2xl">
          <Image src="/mega-trust-logo.png" alt="MegaTrust" width={80} height={80} className="object-contain" />
        </div>
        <h1 dir="ltr" className="text-3xl font-black tracking-tight">Mega <span className="text-[#c9a24b]">Chat</span></h1>
        <p className="text-sm font-medium text-blue-200/80">سجّل الدخول لمتابعة محادثاتك</p>
      </div>

      <form onSubmit={props.doLogin} className="w-full max-w-sm space-y-3">
        <input
          value={props.username}
          onChange={(e) => props.setUsername(e.target.value)}
          placeholder="اسم المستخدم"
          autoCapitalize="none"
          autoCorrect="off"
          dir="ltr"
          className="w-full rounded-2xl border border-white/15 bg-white/10 px-4 py-3.5 text-center text-sm font-bold text-white placeholder:text-white/50 outline-none focus:border-[#c9a24b]"
        />
        <input
          value={props.password}
          onChange={(e) => props.setPassword(e.target.value)}
          type="password"
          placeholder="كلمة المرور"
          dir="ltr"
          className="w-full rounded-2xl border border-white/15 bg-white/10 px-4 py-3.5 text-center text-sm font-bold text-white placeholder:text-white/50 outline-none focus:border-[#c9a24b]"
        />
        {props.loginError && (
          <p className="rounded-xl bg-rose-500/20 px-3 py-2 text-center text-xs font-bold text-rose-200">{props.loginError}</p>
        )}
        <button
          type="submit"
          disabled={props.loginBusy}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#c9a24b] px-4 py-3.5 text-sm font-black text-[#0f2c52] shadow-lg transition active:scale-[0.98] disabled:opacity-60"
        >
          {props.loginBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          دخول
        </button>
      </form>

      <div className="mt-10 text-center leading-relaxed">
        <p className="text-[11px] font-semibold text-blue-200/50">تطبيق — خاص بمجموعة ميجا تراست جروب</p>
        <p className="mt-1 text-[11px] font-bold text-[#c9a24b]">تصميم وتنفيذ م / أحمد عشرى</p>
      </div>
    </div>
  );
}

/* =============================== List screen ============================== */

function ListScreen(props: {
  me: Me; teamTitle: string; conversations: Conversation[]; loadingList: boolean;
  search: string; setSearch: (v: string) => void;
  listTab: "chats" | "groups"; setListTab: (t: "chats" | "groups") => void; groupCount: number;
  notifState: "default" | "granted" | "denied" | "unsupported"; enableNotifications: () => void;
  openChat: (c: Conversation) => void; reload: () => void; doLogout: () => void;
  onNewChat: () => void;
  wordHits: MessageSearchHit[] | null; wordSearching: boolean; openWordHit: (h: MessageSearchHit) => void;
  /** Technical Support only: a long press opens the chat's menu (mark read / unread). */
  onRowMenu?: (c: Conversation) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const showWords = props.search.trim().length >= 2 && (props.wordSearching || (props.wordHits?.length ?? 0) > 0);
  return (
    <div dir="rtl" className="relative flex h-[100dvh] flex-col bg-[#efeae2]">
      {/* Header */}
      <header className="flex items-center gap-3 bg-[#0f2c52] px-4 pb-3 text-white" style={{ paddingTop: "calc(env(safe-area-inset-top) + 12px)" }}>
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white p-1">
          <Image src="/mega-trust-logo.png" alt="" width={28} height={28} className="object-contain" />
        </div>
        <div className="flex-1">
          <h1 className="text-base font-black leading-tight"><span dir="ltr">Mega Chat</span> — {props.teamTitle}</h1>
          <p className="text-[11px] font-medium text-blue-200/70">{props.me.displayName}</p>
        </div>
        <button onClick={props.reload} className="rounded-full p-2 active:bg-white/10" aria-label="تحديث">
          <RefreshCw className="h-5 w-5" />
        </button>
        <div className="relative">
          <button onClick={() => setMenuOpen((v) => !v)} className="rounded-full p-2 active:bg-white/10" aria-label="خروج">
            <LogOut className="h-5 w-5" />
          </button>
          {menuOpen && (
            <div className="absolute end-0 top-11 z-10 w-52 overflow-hidden rounded-xl bg-white text-slate-800 shadow-xl">
              <button
                onClick={() => { setMenuOpen(false); props.enableNotifications(); }}
                className="flex w-full items-center gap-2 border-b border-slate-100 px-4 py-3 text-sm font-bold text-[#0f2c52] active:bg-blue-50"
              >
                <Bell className="h-4 w-4" />
                {props.notifState === "granted" ? "الإشعارات مفعّلة ✓" : "تفعيل الإشعارات"}
              </button>
              <button onClick={props.doLogout} className="flex w-full items-center gap-2 px-4 py-3 text-sm font-bold text-rose-600 active:bg-rose-50">
                <LogOut className="h-4 w-4" />تسجيل الخروج
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Search */}
      <div className="bg-[#0f2c52] px-3 pb-2">
        <div className="flex items-center gap-2 rounded-full bg-white/95 px-3 py-2">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            value={props.search}
            onChange={(e) => props.setSearch(e.target.value)}
            placeholder="بحث بالاسم أو الرقم أو كلمة"
            className="flex-1 bg-transparent text-sm font-semibold text-slate-700 outline-none"
          />
        </div>
      </div>

      {/* Chats / Groups tabs (like WhatsApp) */}
      <div className="flex bg-[#0f2c52]">
        {(["chats", "groups"] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => props.setListTab(tab)}
            className={`flex-1 border-b-[3px] py-2.5 text-sm font-bold transition ${
              props.listTab === tab
                ? "border-[#c9a24b] text-white"
                : "border-transparent text-blue-200/60"
            }`}
          >
            {tab === "chats" ? "المحادثات" : `الجروبات${props.groupCount ? ` (${props.groupCount})` : ""}`}
          </button>
        ))}
      </div>

      {/* Enable-notifications banner — Android shows the permission dialog only on a tap. */}
      {(props.notifState === "default" || props.notifState === "denied") && (
        <button
          onClick={props.enableNotifications}
          className="flex w-full items-center gap-2 bg-blue-50 px-4 py-2.5 text-start active:bg-blue-100"
        >
          <Bell className="h-4 w-4 shrink-0 text-[#c9a24b]" />
          <span className="flex-1 text-xs font-bold text-[#0f2c52]">
            {props.notifState === "denied"
              ? "الإشعارات مرفوضة — فعّلها من إعدادات المتصفح/التطبيق"
              : "فعّل الإشعارات عشان توصلك الرسايل والتطبيق مقفول"}
          </span>
          {props.notifState === "default" && (
            <span className="rounded-full bg-[#c9a24b] px-3 py-1 text-[11px] font-black text-[#0f2c52]">تفعيل</span>
          )}
        </button>
      )}

      {/* List */}
      <div className="flex-1 overflow-y-auto bg-white">
        {props.loadingList ? (
          <div className="flex h-40 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-[#0f2c52]" /></div>
        ) : props.conversations.length === 0 && !showWords ? (
          <div className="flex h-40 flex-col items-center justify-center gap-2 text-slate-400">
            <p className="text-sm font-bold">{props.listTab === "groups" ? "لا توجد جروبات" : "لا توجد محادثات"}</p>
          </div>
        ) : (
          <>
          {props.conversations.map((c) => (
            <ConversationRow key={c.phone} c={c} me={props.me} openChat={props.openChat} onRowMenu={props.onRowMenu} />
          ))}
          {showWords && (
            <div>
              <p className="sticky top-0 z-10 flex items-center gap-1.5 border-y border-slate-100 bg-slate-50 px-4 py-2 text-[12px] font-black text-slate-500">
                <Search className="h-3.5 w-3.5" />
                <span className="truncate">رسائل فيها «{props.search.trim()}»</span>
                {props.wordSearching ? <Loader2 className="ms-auto h-3.5 w-3.5 animate-spin" /> : <span className="ms-auto rounded-full bg-white px-2 text-[11px]">{props.wordHits?.length ?? 0}</span>}
              </p>
              {(props.wordHits || []).map((h) => (
                <button
                  key={`w-${h.phone}`}
                  onClick={() => props.openWordHit(h)}
                  className="flex w-full items-center gap-3 border-b border-slate-100 px-3 py-3 text-start active:bg-slate-50"
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-base font-black text-white" style={{ background: avatarColor(h.phone) }}>
                    {(h.customer_name || h.phone).slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-[15px] font-bold text-slate-900" dir="auto">{h.customer_name || h.phone}</p>
                      <span className="shrink-0 text-[11px] font-semibold text-slate-400">{timeLabel(h.matched_at)}</span>
                    </div>
                    <p className="mt-0.5 truncate text-start text-[13px] font-medium text-slate-500" dir="auto">
                      {String(h.direction || "").toLowerCase() === "outbound" ? <span className="font-bold text-slate-400">انت: </span> : null}
                      {highlightMatch(h.snippet, props.search)}
                    </p>
                    {h.count > 1 && <p className="mt-0.5 text-[11px] font-bold text-[#0f2c52]/70">{h.count} رسائل فيها الكلمة</p>}
                  </div>
                </button>
              ))}
            </div>
          )}
          </>
        )}
      </div>

      {/* New-chat FAB (like WhatsApp) — start a chat with any number. */}
      <button
        onClick={props.onNewChat}
        className="absolute bottom-16 end-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#c9a24b] text-[#0f2c52] shadow-lg transition active:scale-95"
        style={{ marginBottom: "env(safe-area-inset-bottom)" }}
        aria-label="محادثة جديدة"
      >
        <Plus className="h-7 w-7" strokeWidth={2.6} />
      </button>

      <footer className="bg-[#efeae2] py-2 text-center text-[10px] font-bold text-slate-400">
        ملك شركة ميجا تراست © {new Date().getFullYear()}
      </footer>
    </div>
  );
}

/* ============================ Conversation row ============================= */

function ConversationRow({ c, me, openChat, onRowMenu }: {
  c: Conversation; me: Me; openChat: (c: Conversation) => void; onRowMenu?: (c: Conversation) => void;
}) {
  const title = c.customer_name || c.phone;
  const busy = c.locked_by && c.locked_by.toLowerCase() !== me.username.toLowerCase();
  const press = useLongPress(() => onRowMenu?.(c));
  return (
    <button
      onClick={() => {
        if (press.fired.current) {
          press.fired.current = false;
          return;
        }
        openChat(c);
      }}
      {...(onRowMenu ? press.handlers : {})}
      className="flex w-full items-center gap-3 border-b border-slate-100 px-3 py-3 text-start active:bg-slate-50"
      style={onRowMenu ? { WebkitTouchCallout: "none", userSelect: "none" } : undefined}
    >
      <div
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-base font-black text-white"
        style={{ background: c.is_group ? "#4a6572" : avatarColor(c.phone) }}
      >
        {c.is_group ? <Users className="h-6 w-6" /> : title.slice(0, 1).toUpperCase()}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-[15px] font-bold text-slate-900" dir="auto">{title}</p>
          <LineChip instance={c.instance} />
          <span className="shrink-0 text-[11px] font-semibold text-slate-400">{timeLabel(c.last_message_at)}</span>
        </div>
        <div className="mt-0.5 flex items-center gap-1.5">
          <p className="min-w-0 flex-1 truncate text-start text-[13px] font-medium text-slate-500" dir="auto">{c.last_message}</p>
          {busy && <Lock className="h-3 w-3 shrink-0 text-amber-500" />}
          {c.unread_count > 0 && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#c9a24b] px-1.5 text-[11px] font-black text-[#0f2c52]">
              {c.unread_count}
            </span>
          )}
        </div>
      </div>
    </button>
  );
}

/* ============================== Message bubble ============================= */

function MessageBubble({ m, out, flash, openSheet }: {
  m: ThreadMessage; out: boolean; flash: boolean; openSheet?: (m: ThreadMessage) => void;
}) {
  const press = useLongPress(() => openSheet?.(m));
  const hasMedia = Boolean(m.raw_payload?.media);
  const isPlaceholder = /^\[.+\]$/.test((m.body || "").trim());
  const theirs = m.raw_payload?.reaction || "";
  const ours = m.raw_payload?.agent_reaction || "";
  const pills = theirs && ours && theirs === ours ? [{ e: theirs, n: 2 }] : [theirs, ours].filter(Boolean).map((e) => ({ e, n: 1 }));
  return (
    <div
      {...(openSheet ? press.handlers : {})}
      className={`relative max-w-[82%] rounded-2xl px-2.5 py-1.5 shadow-sm transition-shadow ${pills.length ? "mb-3" : ""} ${flash ? "ring-2 ring-amber-400 ring-offset-2" : ""} ${out ? "rounded-tr-sm bg-[#dbe7fb]" : "rounded-tl-sm bg-white"}`}
      style={openSheet ? { WebkitTouchCallout: "none", WebkitUserSelect: "none", userSelect: "none" } : undefined}
    >
      {m.raw_payload?.forwarded ? (
        <p className="mb-0.5 flex items-center gap-1 text-[11px] font-semibold italic text-slate-500">
          <Forward className="h-3 w-3" />محوّلة
        </p>
      ) : null}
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
        <p dir="auto" className="whitespace-pre-wrap break-words text-start text-[14.5px] font-medium leading-6 text-slate-800">{linkify(m.body)}</p>
      )}
      <p className={`mt-0.5 flex items-center justify-end gap-1 text-[10px] ${out ? "text-[#0f2c52]/70" : "text-slate-400"}`}>
        {m.raw_payload?.edited_at ? <span className="font-semibold italic">معدّلة</span> : null}
        {timeLabel(m.created_at)}
        {out && m.status === "sending" && <Loader2 className="h-2.5 w-2.5 animate-spin" />}
        {out && m.status === "failed" && <span className="text-rose-500">✕</span>}
        {out && m.status === "sent" && <Check className="h-3 w-3" />}
        {out && m.status === "delivered" && <CheckCheck className="h-3 w-3" />}
        {out && m.status === "read" && <CheckCheck className="h-3 w-3 text-sky-500" />}
      </p>
      {pills.length > 0 && (
        <button
          onClick={() => openSheet?.(m)}
          className={`absolute -bottom-3.5 flex items-center gap-0.5 rounded-full border border-slate-200 bg-white px-1.5 py-0.5 text-[13px] leading-none shadow-sm ${out ? "start-2" : "end-2"}`}
        >
          {pills.map((p) => (
            <span key={p.e} className="inline-flex items-center gap-0.5">
              {p.e}
              {p.n > 1 ? <span className="text-[10px] font-bold text-slate-500">{p.n}</span> : null}
            </span>
          ))}
        </button>
      )}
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
  canCall: boolean; onCall: () => void; readOnly?: boolean;
  meUsername: string; isSupport: boolean;
  editing: ThreadMessage | null; cancelEdit: () => void; nowTick: number; flashId: string | null;
  openSheet: (m: ThreadMessage) => void;
  attachFile: (f: File) => Promise<void>;
  onComposerPaste: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  onLeaveUnread: () => void;
}) {
  const { active } = props;
  const title = active.customer_name || active.phone;
  // Technical Support's ready-made replies: the ⚡ sheet, or "/" at the start of a message.
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState("");
  const [slashDismissed, setSlashDismissed] = useState<string | null>(null);
  const canQuick = props.isSupport && !props.readOnly && !props.editing;
  const slashMode = canQuick && /^\/[^\n]*$/.test(props.composer) && props.composer !== slashDismissed;
  const quickList: QuickReply[] = canQuick && (quickOpen || slashMode) ? searchQuickReplies(slashMode ? props.composer.slice(1) : quickQuery) : [];
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const pickQuick = (r: QuickReply) => {
    const cur = props.composer;
    const next = !cur.trim() || /^\/[^\n]*$/.test(cur) ? r.text : `${cur.replace(/\s+$/, "")}\n${r.text}`;
    props.setComposer(next);
    setQuickOpen(false);
    setQuickQuery("");
    setSlashDismissed(null);
    requestAnimationFrame(() => composerRef.current?.focus());
  };
  // The composer grows with its text (a quick reply runs several lines).
  useEffect(() => {
    const box = composerRef.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${Math.min(box.scrollHeight, 112)}px`;
  }, [props.composer]);
  return (
    <div dir="rtl" className="flex h-[100dvh] flex-col bg-[#efeae2]">
      {/* Header */}
      <header className="flex items-center gap-2 bg-[#0f2c52] px-2 pb-2 text-white" style={{ paddingTop: "calc(env(safe-area-inset-top) + 8px)" }}>
        <button onClick={props.closeChat} className="rounded-full p-2 active:bg-white/10" aria-label="رجوع">
          <ArrowRight className="h-5 w-5" />
        </button>
        <div className="flex h-9 w-9 items-center justify-center rounded-full text-sm font-black text-white" style={{ background: avatarColor(active.phone) }}>
          {title.slice(0, 1).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold" dir="ltr">{title}</p>
          <div className="flex items-center gap-1.5">
            <p className="truncate text-[11px] font-medium text-blue-200/70" dir="ltr">{active.phone}</p>
            {/* Which of our lines this thread is on — the reply goes out on it. */}
            <LineChip instance={active.instance} />
          </div>
        </div>
        {/* Technical Support: leave this chat as unread for later (in the system only). */}
        {props.isSupport && !props.readOnly && !active.is_group && (
          <button onClick={props.onLeaveUnread} className="rounded-full p-2 active:bg-white/10" aria-label="غير مقروءة" title="ترجع غير مقروءة">
            <Mail className="h-5 w-5" />
          </button>
        )}
        {/* Call the customer via the call-center line (WebRTC) — like WhatsApp's call icon. */}
        {props.canCall && !active.is_group && (
          <button onClick={props.onCall} className="rounded-full p-2 active:bg-white/10" aria-label="اتصال">
            <Phone className="h-5 w-5" />
          </button>
        )}
      </header>

      {/* Thread */}
      <div
        ref={props.threadRef}
        className="flex-1 space-y-1.5 overflow-y-auto px-3 py-3"
        style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='40'%3E%3Cpath d='M0 39h40M39 0v40' stroke='%23d9d2c7' stroke-width='.5' opacity='.4'/%3E%3C/svg%3E\")" }}
      >
        {props.loadingThread && props.messages.length === 0 ? (
          <div className="flex h-full items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-[#0f2c52]" /></div>
        ) : (
          props.messages.map((m, idx) => {
            const out = String(m.direction || "").toLowerCase() !== "inbound";
            const prev = props.messages[idx - 1];
            const showDate = !prev || dayKey(prev.created_at) !== dayKey(m.created_at);
            return (
              <Fragment key={m.id}>
                {showDate && (
                  <div className="my-2 flex justify-center">
                    <span className="rounded-full bg-white/85 px-3 py-1 text-[11px] font-bold text-slate-500 shadow-sm">{dayLabel(m.created_at)}</span>
                  </div>
                )}
                <div id={`m-msg-${m.id}`} className={`flex ${out ? "justify-start" : "justify-end"}`}>
                  {/* Long press opens the message's menu: reactions, copy, edit, forward. */}
                  <MessageBubble
                    m={m}
                    out={out}
                    flash={props.flashId === m.id}
                    openSheet={props.readOnly || m.id.startsWith("tmp-") ? undefined : props.openSheet}
                  />
                </div>
              </Fragment>
            );
          })
        )}
      </div>

      {/* Composer */}
      {props.readOnly ? (
        <div className="bg-[#efeae2] px-3 pb-[calc(env(safe-area-inset-bottom)+10px)] pt-3">
          <p className="flex items-center justify-center gap-2 rounded-full bg-slate-200 px-4 py-2.5 text-xs font-bold text-slate-600">
            <Eye className="h-4 w-4" /> وضع المتابعة فقط — لا يمكنك الرد على المحادثات
          </p>
        </div>
      ) : (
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
        {props.editing && (
          <div className="mb-1.5 flex items-center gap-2 rounded-xl border-r-4 border-emerald-500 bg-white px-3 py-2">
            <Pencil className="h-4 w-4 shrink-0 text-emerald-600" />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-black text-emerald-700">
                تعديل الرسالة · فاضل {Math.max(0, Math.ceil((EDIT_WINDOW_MS - (props.nowTick - new Date(props.editing.created_at).getTime())) / 60000))} دقيقة
              </p>
              <p className="truncate text-xs font-semibold text-slate-500" dir="auto">{props.editing.body}</p>
            </div>
            <button onClick={props.cancelEdit} className="p-1 text-slate-400" aria-label="إلغاء التعديل"><X className="h-4 w-4" /></button>
          </div>
        )}
        {quickList.length > 0 || (canQuick && (quickOpen || slashMode)) ? (
          <div className="mb-1.5 overflow-hidden rounded-2xl bg-white shadow-lg">
            <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
              <Zap className="h-4 w-4 shrink-0 text-emerald-600" />
              {slashMode ? (
                <p className="flex-1 text-[12px] font-bold text-slate-500">ردود جاهزة — كمّل كتابة عشان تدوّر</p>
              ) : (
                <input
                  value={quickQuery}
                  onChange={(e) => setQuickQuery(e.target.value)}
                  placeholder="دوّر في الردود الجاهزة..."
                  className="flex-1 bg-transparent text-sm font-semibold text-slate-800 outline-none"
                />
              )}
              <button
                onClick={() => {
                  setQuickOpen(false);
                  if (slashMode) setSlashDismissed(props.composer);
                }}
                className="p-1 text-slate-400"
                aria-label="قفل"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-64 overflow-y-auto">
              {quickList.length === 0 ? (
                <p className="p-4 text-center text-xs font-semibold text-slate-400">مفيش رد جاهز بالكلمة دي</p>
              ) : (
                quickList.map((r) => (
                  <button key={r.key} onClick={() => pickQuick(r)} className="block w-full border-b border-slate-50 px-3 py-2.5 text-start active:bg-emerald-50">
                    <span className="block text-[13px] font-black text-slate-900" dir="auto">{r.title}</span>
                    <span
                      className="mt-0.5 block whitespace-pre-line text-[12px] font-medium leading-5 text-slate-500"
                      dir="auto"
                      style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}
                    >
                      {r.text}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        ) : null}
        {props.attachment && (
          <div className="mb-1.5 flex items-center gap-2 rounded-xl bg-white px-2.5 py-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-100 text-[9px] font-black text-[#0f2c52]">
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
            accept="image/*,video/mp4,video/quicktime,video/3gpp,video/webm,audio/*,application/pdf,.doc,.docx,.xls,.xlsx"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void props.attachFile(f);
            }}
          />
          <div className="flex flex-1 items-end gap-1 rounded-3xl bg-white px-2 py-1">
            <button
              onClick={() => props.fileRef.current?.click()}
              disabled={props.lockedByOther || Boolean(props.editing)}
              className="p-2 text-slate-400 disabled:opacity-30"
              aria-label="إرفاق"
            >
              <Paperclip className="h-5 w-5" />
            </button>
            {canQuick && (
              <button
                onClick={() => {
                  setQuickQuery("");
                  setQuickOpen((v) => !v);
                }}
                disabled={props.lockedByOther}
                className={`p-2 disabled:opacity-30 ${quickOpen ? "text-emerald-600" : "text-slate-400"}`}
                aria-label="ردود جاهزة"
              >
                <Zap className="h-5 w-5" />
              </button>
            )}
            <textarea
              ref={composerRef}
              value={props.composer}
              onChange={(e) => props.setComposer(e.target.value)}
              onPaste={props.onComposerPaste}
              onKeyDown={(e) => {
                if (slashMode && e.key === "Enter" && !e.shiftKey && quickList.length > 0) {
                  e.preventDefault();
                  pickQuick(quickList[0]);
                } else if (e.key === "Escape" && props.editing) {
                  props.cancelEdit();
                }
              }}
              rows={1}
              disabled={props.lockedByOther}
              placeholder={props.lockedByOther ? "مقفولة — موظف آخر بيرد" : props.editing ? "اكتب النص الجديد" : "اكتب رسالة"}
              className="max-h-28 flex-1 resize-none bg-transparent py-2 text-[15px] font-medium text-slate-800 outline-none disabled:cursor-not-allowed"
            />
            {/* Record + send a WhatsApp voice note (hidden while typing, like WhatsApp). */}
            {!props.lockedByOther && !props.editing && !props.composer.trim() && !props.attachment && (
              <VoiceRecorderButton onRecorded={props.sendVoiceNote} isAr />
            )}
          </div>
          <button
            onClick={props.send}
            disabled={props.sending || props.lockedByOther || (!props.composer.trim() && !props.attachment)}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full shadow-md transition active:scale-95 disabled:opacity-40 ${props.editing ? "bg-emerald-600 text-white" : "bg-[#c9a24b] text-[#0f2c52]"}`}
            aria-label={props.editing ? "حفظ التعديل" : "إرسال"}
          >
            {props.sending ? <Loader2 className="h-5 w-5 animate-spin" /> : props.editing ? <Check className="h-5 w-5" /> : <Send className="h-5 w-5" />}
          </button>
        </div>
      </div>
      )}
    </div>
  );
}

/* ============================= New-chat screen ============================= */

function NewChatScreen(props: {
  contactsSupported: boolean;
  conversations: Conversation[];
  pickContacts: () => Promise<{ name: string; tel: string }[]>;
  startChatWith: (phone: string, name?: string) => void;
  onClose: () => void;
}) {
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<{ name: string; tel: string }[]>([]);
  const [picking, setPicking] = useState(false);
  const [q, setQ] = useState("");

  async function doPick() {
    setPicking(true);
    try {
      setPicked(await props.pickContacts());
    } finally {
      setPicking(false);
    }
  }

  const existing = props.conversations
    .filter((c) => !c.is_group)
    .filter((c) =>
      !q.trim()
        ? true
        : c.phone.includes(q.replace(/\D/g, "")) || (c.customer_name || "").toLowerCase().includes(q.trim().toLowerCase()),
    );

  return (
    <div dir="rtl" className="flex h-[100dvh] flex-col bg-[#efeae2]">
      <header className="flex items-center gap-3 bg-[#0f2c52] px-3 pb-3 text-white" style={{ paddingTop: "calc(env(safe-area-inset-top) + 12px)" }}>
        <button onClick={props.onClose} className="rounded-full p-2 active:bg-white/10" aria-label="رجوع"><ArrowRight className="h-5 w-5" /></button>
        <h1 className="text-base font-black">محادثة جديدة</h1>
      </header>

      <div className="flex-1 overflow-y-auto">
        {/* Manual number */}
        <div className="bg-white p-4">
          <label className="block">
            <span className="mb-1 block text-[11px] font-black text-slate-500">رقم الواتساب (بمفتاح الدولة)</span>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/[^\d+]/g, ""))}
              placeholder="2010xxxxxxxx"
              dir="ltr"
              inputMode="tel"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-center font-mono text-sm font-bold text-slate-800 outline-none focus:border-[#c9a24b]"
            />
          </label>
          <label className="mt-2 block">
            <span className="mb-1 block text-[11px] font-black text-slate-500">الاسم (اختياري)</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="اسم العميل"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm font-bold text-slate-800 outline-none focus:border-[#c9a24b]"
            />
          </label>
          <button
            onClick={() => props.startChatWith(phone, name)}
            disabled={phone.replace(/\D/g, "").length < 8}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[#c9a24b] py-3 text-sm font-black text-[#0f2c52] transition active:scale-[0.98] disabled:opacity-40"
          >
            <Send className="h-4 w-4" /> ابدأ المحادثة
          </button>

          {props.contactsSupported && (
            <button
              onClick={doPick}
              disabled={picking}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-[#0f2c52]/20 py-3 text-sm font-bold text-[#0f2c52] active:bg-blue-50 disabled:opacity-50"
            >
              {picking ? <Loader2 className="h-4 w-4 animate-spin" /> : <Contact className="h-4 w-4" />} اختر من جهات الاتصال
            </button>
          )}
          {!props.contactsSupported && (
            <p className="mt-2 text-center text-[11px] font-semibold text-slate-400">
              اكتب الرقم يدوياً — قراءة جهات الاتصال متاحة على متصفح Chrome
            </p>
          )}
        </div>

        {/* Picked contacts */}
        {picked.length > 0 && (
          <div className="mt-2 bg-white">
            <p className="px-4 pt-3 text-[11px] font-black text-slate-400">من جهات الاتصال</p>
            {picked.map((c, i) => (
              <button
                key={`${c.tel}-${i}`}
                onClick={() => props.startChatWith(c.tel, c.name)}
                className="flex w-full items-center gap-3 border-b border-slate-100 px-4 py-3 text-start active:bg-slate-50"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-base font-black text-white" style={{ background: avatarColor(c.tel) }}>
                  {(c.name || c.tel).slice(0, 1).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-bold text-slate-900">{c.name || c.tel}</p>
                  <p className="truncate text-[12px] text-slate-400" dir="ltr">{c.tel}</p>
                </span>
                <Phone className="h-4 w-4 shrink-0 text-[#c9a24b]" />
              </button>
            ))}
          </div>
        )}

        {/* Existing conversations — quick jump */}
        <div className="mt-2 bg-white">
          <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-2">
            <Search className="h-4 w-4 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث في المحادثات" className="flex-1 bg-transparent py-1 text-sm font-semibold text-slate-700 outline-none" />
          </div>
          {existing.map((c) => {
            const title = c.customer_name || c.phone;
            return (
              <button
                key={c.phone}
                onClick={() => props.startChatWith(c.phone, c.customer_name || undefined)}
                className="flex w-full items-center gap-3 border-b border-slate-100 px-4 py-3 text-start active:bg-slate-50"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-base font-black text-white" style={{ background: avatarColor(c.phone) }}>
                  {title.slice(0, 1).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-bold text-slate-900">{title}</p>
                  <p className="truncate text-[12px] text-slate-400" dir="ltr">{c.phone}</p>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
